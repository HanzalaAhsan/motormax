"""Concurrency tests executed against PostgreSQL row locking (not SQLite)."""
import threading
import traceback
from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.utils import timezone

from apps.accounts.models import User
from apps.auctions.models import Auction, AuctionResult
from apps.bidding.models import Bid
from apps.bidding.services.close_auction import finalize_auction_locked
from apps.notifications.models import Notification
from tests.conftest import client_for
from tests.helpers import make_auction, place_bid_via_api

pytestmark = pytest.mark.django_db(transaction=True, databases=["default"])


def run_concurrently(worker_count, target):
    barrier = threading.Barrier(worker_count)
    results = []
    errors = []
    lock = threading.Lock()

    def runner(index):
        try:
            barrier.wait(timeout=10)
            value = target(index, barrier)
            with lock:
                results.append(value)
        except Exception:
            with lock:
                errors.append(traceback.format_exc())
        finally:
            connection.close()

    threads = [threading.Thread(target=runner, args=(i,)) for i in range(worker_count)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert not errors, "Worker errors:\n" + "\n".join(errors)
    return results


def _client_for_user_id(user_id):
    user = User.objects.get(pk=user_id)
    return client_for(user)


def test_simultaneous_identical_bids_only_one_is_accepted(bidder, bidder2):
    auction = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    user_ids = [bidder.id, bidder2.id]

    def worker(index, barrier):
        client = _client_for_user_id(user_ids[index])
        response = place_bid_via_api(client, auction.id, "1000000.00", idempotency_key=f"same-{index}")
        return response.status_code, response.data

    results = run_concurrently(2, worker)
    statuses = sorted(code for code, _ in results)
    assert statuses == [201, 409], results
    rejected = [data for code, data in results if code == 409][0]
    assert rejected["code"] == "BID_TOO_LOW"

    auction.refresh_from_db()
    bids = list(Bid.objects.filter(auction=auction))
    assert len(bids) == 1
    assert auction.bids_count == 1
    assert auction.current_price == bids[0].amount == Decimal("1000000.00")
    assert auction.current_highest_bid_id == bids[0].id
    assert auction.minimum_next_bid == Decimal("1050000.00")


def test_six_simultaneous_bidders_preserve_strict_ordering_and_consistency(db):
    users = [
        User.objects.create_user(
            email=f"racer{i}@example.com", password="RacerPass123!", full_name=f"Racer {i}", is_email_verified=True
        )
        for i in range(6)
    ]
    auction = make_auction(status="LIVE", starting_price=Decimal("1000000"), minimum_increment=Decimal("50000"))
    amounts = ["1000000.00", "1050000.00", "1100000.00", "1150000.00", "1200000.00", "1250000.00"]
    user_ids = [u.id for u in users]

    def worker(index, barrier):
        client = _client_for_user_id(user_ids[index])
        response = place_bid_via_api(client, auction.id, amounts[index], idempotency_key=f"race-{index}")
        return amounts[index], response.status_code, response.data

    results = run_concurrently(6, worker)
    accepted = [(Decimal(amount), data) for amount, code, data in results if code == 201]
    rejected = [(amount, code, data) for amount, code, data in results if code != 201]
    assert len(accepted) >= 1
    assert len(accepted) + len(rejected) == 6
    assert all(code == 409 and data["code"] in ("BID_TOO_LOW", "BID_CONFLICT") for _, code, data in rejected)

    auction.refresh_from_db()
    db_bids = list(Bid.objects.filter(auction=auction).order_by("created_at", "amount"))
    assert len(db_bids) == len(accepted)
    assert auction.bids_count == len(db_bids)

    # Accepted amounts and timestamps are strictly ordered with at least one increment between them.
    for earlier, later in zip(db_bids, db_bids[1:]):
        assert later.amount >= earlier.amount + auction.minimum_increment
        assert later.created_at >= earlier.created_at

    highest = max(db_bids, key=lambda b: b.amount)
    assert auction.current_price == highest.amount
    assert auction.current_highest_bid_id == highest.id
    assert auction.minimum_next_bid == highest.amount + auction.minimum_increment
    # No two accepted bids share an amount (also enforced by DB constraint)
    assert len({b.amount for b in db_bids}) == len(db_bids)
    # A bid below the final accepted price can never be accepted afterwards
    lowest_user = _client_for_user_id(user_ids[0])
    stale = place_bid_via_api(lowest_user, auction.id, "1000000.00", idempotency_key="stale-after-race")
    assert stale.status_code == 409


def test_concurrent_idempotent_retries_create_one_bid(bidder):
    auction = make_auction(status="LIVE")
    user_id = bidder.id

    def worker(index, barrier):
        client = _client_for_user_id(user_id)
        response = place_bid_via_api(client, auction.id, "1000000.00", idempotency_key="same-network-retry")
        return response.status_code, response.data

    results = run_concurrently(4, worker)
    created = [d for c, d in results if c == 201]
    replayed = [d for c, d in results if c == 200]
    assert len(created) == 1, results
    assert len(replayed) == 3, results
    assert all(d["idempotent_replay"] is True for d in replayed)
    bid_ids = {d["bid"]["id"] for _, d in results}
    assert len(bid_ids) == 1
    assert Bid.objects.filter(auction=auction, idempotency_key="same-network-retry").count() == 1
    auction.refresh_from_db()
    assert auction.bids_count == 1


def test_concurrent_finalization_creates_exactly_one_result_and_notification_set(bidder, bidder2):
    auction = make_auction(
        status="LIVE", start_delta=timedelta(hours=-2), end_delta=timedelta(seconds=-5),
        starting_price=Decimal("1500000"), minimum_increment=Decimal("50000"),
    )
    # Bypass time guard to seed two accepted bids on an already-ended auction.
    auction.effective_end_at = timezone.now() + timedelta(minutes=5)
    auction.end_at = auction.effective_end_at
    auction.save(update_fields=["effective_end_at", "end_at"])
    assert place_bid_via_api(client_for(bidder), auction.id, "1500000.00", "seed-close-1").status_code == 201
    assert place_bid_via_api(client_for(bidder2), auction.id, "1550000.00", "seed-close-2").status_code == 201
    auction.refresh_from_db()
    past = timezone.now() - timedelta(seconds=1)
    auction.end_at = past
    auction.effective_end_at = past
    auction.save(update_fields=["effective_end_at", "end_at"])

    def worker(index, barrier):
        with __import__("django.db").db.transaction.atomic():
            locked = Auction.objects.select_for_update().get(pk=auction.id)
            result_auction, created = finalize_auction_locked(locked, reason="SCHEDULED", force=False)
        return created, result_auction.status

    results = run_concurrently(5, worker)
    created_flags = [created for created, _ in results]
    assert created_flags.count(True) == 1, results
    assert created_flags.count(False) == 4
    assert AuctionResult.objects.filter(auction=auction).count() == 1

    result = AuctionResult.objects.get(auction=auction)
    assert result.result_status == "SOLD"
    assert result.winner_id == bidder2.id
    assert result.final_amount == Decimal("1550000.00")
    assert result.winning_bid_id is not None
    auction.refresh_from_db()
    assert auction.status == "COMPLETED"
    assert auction.closed_at is not None
    # Result notifications created exactly once per bidder
    assert Notification.objects.filter(user=bidder2, type="AUCTION_WON", auction=auction).count() == 1
    assert Notification.objects.filter(user=bidder, type="AUCTION_LOST", auction=auction).count() == 1
