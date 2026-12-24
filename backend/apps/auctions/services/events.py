"""Public-safe realtime event payload builders. Never include private bidder data."""
from django.utils import timezone

from common.utilities import decimal_to_str, iso_z


def _base(auction, event_type):
    return {
        "type": event_type,
        "auction_id": str(auction.id),
        "server_time": iso_z(timezone.now()),
    }


def auction_state_payload(auction, participants_count=None):
    payload = _base(auction, "AUCTION_STATE")
    payload.update(
        {
            "status": auction.status,
            "currency": auction.currency,
            "starting_price": decimal_to_str(auction.starting_price),
            "current_price": decimal_to_str(auction.current_price),
            "minimum_increment": decimal_to_str(auction.minimum_increment),
            "minimum_next_bid": decimal_to_str(auction.minimum_next_bid),
            "has_bids": auction.has_accepted_bids,
            "bids_count": auction.bids_count,
            "start_at": iso_z(auction.start_at),
            "ends_at": iso_z(auction.effective_end_at),
            "original_end_at": iso_z(auction.end_at),
            "anti_sniping_enabled": auction.anti_sniping_enabled,
            "extension_seconds": auction.extension_seconds,
            "maximum_extensions": auction.maximum_extensions,
            "extension_count": auction.extension_count,
            "published_at": iso_z(auction.published_at),
            "closed_at": iso_z(auction.closed_at),
        }
    )
    if participants_count is not None:
        payload["participants_count"] = participants_count
    return payload


def bid_accepted_payload(auction, bid, display_name):
    payload = _base(auction, "BID_ACCEPTED")
    payload.update(
        {
            "bid": {
                "id": str(bid.id),
                "amount": decimal_to_str(bid.amount),
                "created_at": iso_z(bid.created_at),
                "display_name": display_name,
            },
            "currency": auction.currency,
            "current_price": decimal_to_str(auction.current_price),
            "minimum_next_bid": decimal_to_str(auction.minimum_next_bid),
            "bids_count": auction.bids_count,
            "ends_at": iso_z(auction.effective_end_at),
        }
    )
    return payload


def auction_started_payload(auction):
    payload = _base(auction, "AUCTION_STARTED")
    payload.update(
        {
            "status": auction.status,
            "currency": auction.currency,
            "starting_price": decimal_to_str(auction.starting_price),
            "current_price": decimal_to_str(auction.current_price),
            "minimum_next_bid": decimal_to_str(auction.minimum_next_bid),
            "ends_at": iso_z(auction.effective_end_at),
        }
    )
    return payload


def auction_extended_payload(auction, extension_seconds, previous_ends_at=None):
    payload = _base(auction, "AUCTION_EXTENDED")
    payload.update(
        {
            "ends_at": iso_z(auction.effective_end_at),
            "previous_ends_at": iso_z(previous_ends_at),
            "extension_seconds": extension_seconds,
            "extension_count": auction.extension_count,
            "maximum_extensions": auction.maximum_extensions,
        }
    )
    return payload


def auction_ended_payload(auction, result=None):
    payload = _base(auction, "AUCTION_ENDED")
    payload.update(
        {
            "status": auction.status,
            "result_status": result.result_status if result else None,
            "currency": auction.currency,
            "final_amount": decimal_to_str(result.final_amount) if result else decimal_to_str(auction.current_price),
            "closed_at": iso_z(auction.closed_at),
        }
    )
    return payload


def auction_cancelled_payload(auction, reason=""):
    payload = _base(auction, "AUCTION_CANCELLED")
    payload.update({"status": auction.status, "reason": reason, "closed_at": iso_z(auction.closed_at)})
    return payload


def outbid_payload(auction):
    payload = _base(auction, "OUTBID_NOTIFICATION")
    payload.update(
        {
            "currency": auction.currency,
            "current_price": decimal_to_str(auction.current_price),
            "minimum_next_bid": decimal_to_str(auction.minimum_next_bid),
            "ends_at": iso_z(auction.effective_end_at),
        }
    )
    return payload
