"""Directional synthetic daily forecast, with strictly time-ordered backtests."""
from datetime import timedelta
from decimal import Decimal
from math import ceil, isfinite
from statistics import mean

MIN_TRAIN=28
MAX_TRAIN=60
MIN_ERRORS=10
MAX_HORIZON=30

def clamp(x):
    return min(100.0,max(0.0,x))

def coefficients(values):
    n=len(values)
    xbar=(n-1)/2
    ybar=mean(values)
    slope=sum((i-xbar)*(y-ybar) for i,y in enumerate(values))/sum((i-xbar)**2 for i in range(n))
    return ybar+slope*(n-1-xbar),slope

def linear(values,h):
    intercept,slope=coefficients(values)
    return clamp(intercept+slope*h)

def rolling(values):
    return mean(values[-7:])

def forecast(points,horizon,reduction):
    if type(horizon) is not int or not 1<=horizon<=MAX_HORIZON or not isfinite(reduction) or not 0<=reduction<=100:
        raise ValueError("invalid forecast parameters")
    # Only a contiguous suffix of full UTC days with valid, active evidence.
    days=[]
    ordered=sorted(points,key=lambda x:x["starts_at"])
    # Ambiguous duplicate or overlapping observations cannot form a valid training series.
    if any(left["ends_at"]>right["starts_at"] for left,right in zip(ordered,ordered[1:])):
        ordered=[]
    for row in ordered:
        a,b=row["starts_at"],row["ends_at"]
        value=row["rate"]
        if b-a!=timedelta(days=1) or a.hour or a.minute or a.second or a.microsecond or isinstance(value,bool) or not isinstance(value,(int,float,Decimal)) or not isfinite(value) or not 0<=value<=100:
            days=[]
            continue
        if days and a!=days[-1]["ends_at"]:
            days=[]
        days.append(row)
    out={"definition":"synthetic-linear-v1","status":"insufficient_history","training_days":len(days),
         "minimum_days":MIN_TRAIN,"horizon_days":horizon,"assumed_reduction_percent":reduction,
         "scenario_label":"Illustrative relative reduction; not estimated treatment effect",
         "band_label":"Empirical absolute backtest error envelope; not a confidence interval",
         "history_source_ids":sorted({x["source_id"] for x in days}),"backtest":[],"projection":[]}
    if len(days)<MIN_TRAIN:
        return out
    values=[float(x["rate"]) for x in days]
    # Walk-forward: at each origin only observations strictly before the predicted day.
    training=values[-MAX_TRAIN:]
    intercept,slope=coefficients(training)
    origins={i:(*coefficients(values[max(0,i-MAX_TRAIN):i]),rolling(values[max(0,i-MAX_TRAIN):i])) for i in range(MIN_TRAIN,len(values))}
    for h in range(1,horizon+1):
        errors=[]
        baseline_errors=[]
        for i in range(MIN_TRAIN,len(values)-h+1):
            base,trend,rolling_value=origins[i]
            actual=values[i+h-1]
            errors.append(abs(clamp(base+trend*h)-actual))
            baseline_errors.append(abs(rolling_value-actual))
        quantile=sorted(errors)[ceil(.9*len(errors))-1] if len(errors)>=MIN_ERRORS else None
        baseline=clamp(intercept+slope*h)
        out["backtest"].append({"horizon":h,"samples":len(errors),"linear_mae_pp":round(mean(errors),6) if errors else None,
            "rolling_mae_pp":round(mean(baseline_errors),6) if errors else None,"p90_abs_error_pp":round(quantile,6) if quantile is not None else None})
        a=days[-1]["ends_at"]+timedelta(days=h-1)
        out["projection"].append({"starts_at":a,"ends_at":a+timedelta(days=1),"no_action":round(baseline,6),
            "with_action":round(baseline*(1-reduction/100),6),"lower":round(clamp(baseline-quantile),6) if quantile is not None else None,
            "upper":round(clamp(baseline+quantile),6) if quantile is not None else None})
    out["status"]="directional" if out["backtest"][-1]["samples"]>=MIN_ERRORS else "limited_validation"
    return out
