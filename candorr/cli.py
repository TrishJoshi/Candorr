"""python -m candorr.cli --name Candor --one-liner ... --competitors a,b --tech x,y [--id ID]"""
from __future__ import annotations

import argparse
import json
import logging

from candorr.analyze import run
from candorr.queries import Profile


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True)
    ap.add_argument("--one-liner", default="")
    ap.add_argument("--site", default="")
    ap.add_argument("--audience", default="")
    ap.add_argument("--competitors", default="")
    ap.add_argument("--tech", default="")
    ap.add_argument("--id", default=None, help="report id (reuses cached steps)")
    ap.add_argument("--provider", default=None, help="keenable | contextdev")
    ap.add_argument("--queries", type=int, default=30)
    ap.add_argument("--no-objective", action="store_true", help="plain keyword search (old pipeline)")
    ap.add_argument("--no-extract", action="store_true", help="use search snippets, skip page extraction")
    a = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    for _n in ("httpx", "httpx2"):
        logging.getLogger(_n).setLevel(logging.WARNING)
    split = lambda s: [x.strip() for x in s.split(",") if x.strip()]
    p = Profile(name=a.name, one_liner=a.one_liner, site=a.site, audience=a.audience,
                competitors=split(a.competitors), tech=split(a.tech))
    rep = run(p, a.id, provider=a.provider, n_queries=a.queries,
              objective=not a.no_objective, extract=not a.no_extract)
    print(json.dumps(rep["stats"], indent=1))
    for n in rep["narratives"][:15]:
        print(f"  #{n['id']:>2} [{n['size']:>3}] {n['momentum']:>7} {n['stance'] or '':>8}  {n['label']}")
    for o in rep.get("insights", []):
        print(f"  * [{o['kind']}] {o['title']}")
    print(f"report: data/reports/{rep['id']}/report.json")


if __name__ == "__main__":
    main()
