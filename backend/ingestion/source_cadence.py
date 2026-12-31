"""Independent source update contracts; polling is not observation grain."""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

DISPATCH_MINUTES=15
DEFAULT_WASTE_MINUTES=60
DEFAULT_QUALITY_MINUTES=15
# UTC boundaries and dispatcher ticks must align; no silently rounded schedules.
ALLOWED_MINUTES=frozenset(n for n in range(DISPATCH_MINUTES,1441,DISPATCH_MINUTES) if 1440%n==0)


def checked_minutes(value):
    if type(value) is not int or value not in ALLOWED_MINUTES:
        raise ValueError("invalid_source_cadence")
    return value


@dataclass(frozen=True)
class SourceCadences:
    waste:int=DEFAULT_WASTE_MINUTES
    quality:int=DEFAULT_QUALITY_MINUTES
    states:None=None

    def __post_init__(self):
        checked_minutes(self.waste)
        checked_minutes(self.quality)
        if self.states is not None:
            raise ValueError("machine_state_cadence_unconfirmed")

    @classmethod
    def from_dict(cls,values):
        if not isinstance(values,dict) or set(values)!={"waste","quality","states"}:
            raise ValueError("invalid_source_cadences")
        return cls(**values)

    def minutes(self,kind):
        if kind not in ("waste","quality","states"):
            raise ValueError("unknown_source_kind")
        return getattr(self,kind)

    def as_dict(self):
        return {"waste":self.waste,"quality":self.quality,"states":self.states}


def utc_naive(value):
    if not isinstance(value,datetime) or value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("explicit_timezone_required")
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def due_since(now,minutes):
    if minutes is None:
        return None
    minutes=checked_minutes(minutes)
    at=utc_naive(now)
    midnight=at.replace(hour=0,minute=0,second=0,microsecond=0)
    return midnight+timedelta(minutes=((at.hour*60+at.minute)//minutes)*minutes)


def aligned(naive,minutes):
    checked_minutes(minutes)
    return not (naive.second or naive.microsecond or (naive.hour*60+naive.minute)%minutes)


def freshness(minutes,last_evidence,now,*,historical=False):
    """Source coverage end, not HTTP poll time or ingestion execution timestamp."""
    at=utc_naive(now)
    last=utc_naive(last_evidence) if last_evidence is not None else None
    if minutes is not None:
        checked_minutes(minutes)
    if last is None:
        status="unavailable"
    elif last>at:
        status="future_evidence"
    elif historical:
        status="historical_only"
    elif minutes is None:
        status="cadence_unconfirmed"
    else:
        status="within_cadence" if at-last<=timedelta(minutes=minutes) else "overdue"
    return {"update_minutes":minutes,"latest_evidence_end":last.isoformat()+"Z" if last is not None else None,
            "status":status}
