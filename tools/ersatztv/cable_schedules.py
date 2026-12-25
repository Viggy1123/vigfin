#!/usr/bin/env python3
"""Give the ErsatzTV channels a cable-style week: prime time at 8 PM and holiday marathons.

Run with ErsatzTV stopped (the wrapper in README.md does that and makes a backup):
    python3 -I cable_schedules.py /path/to/ersatztv.sqlite3

What it changes, per channel built by Vigfin's channel scripts:
  * Prime time, every night at 8 PM (starts when the show on before it ends, so there is no dead air):
      - TV channels: a block of back-to-back episodes of one show, in order (4 for half-hour channels, 2 for dramas).
      - Movie channels: a recent release (last 10 years) from the channel's genre, when there are enough of them.
  * Holiday marathons (alternate schedules limited to a date range, every year):
      - Christmas (Dec 1-23 prime time specials, Dec 24-25 all day), Halloween (Oct 1-30 / Oct 31),
        Thanksgiving (Nov 20-28 prime time), Valentine's (Feb 7-13 / Feb 14).
      - A channel only gets a holiday when its genre has enough holiday titles; all-day marathons need more.
  * Clears each touched channel's schedule so ErsatzTV rebuilds it from now when it starts.

It is safe to run again: everything it made before is removed and rebuilt.
"""
import datetime
import json
import sqlite3
import sys

TV = {  # channel name -> (show genres, episodes per prime time block)
    "Sitcoms": (["comedy"], 4),
    "Cartoons": (["animation"], 4),
    "TV Drama": (["drama"], 2),
    "Crime TV": (["crime"], 2),
    "Reality TV": (["reality"], 3),
    "Sci-Fi TV": (["sci-fi & fantasy", "science fiction"], 2),
}
MOVIES = {  # channel name -> movie genres
    "Comedy": ["comedy"],
    "Action": ["action"],
    "Horror": ["horror"],
    "Sci-Fi": ["science fiction"],
    "Thriller": ["thriller"],
    "Drama": ["drama"],
    "Family": ["animation", "family"],
    "Romance": ["romance"],
    "Crime": ["crime"],
    "Adventure": ["adventure"],
    "Documentaries": ["documentary"],
}
# holiday -> (search word, season range or None, day range or None); ranges are (start month, day, end month, day)
HOLIDAYS = {
    "Christmas": ("christmas", (12, 1, 12, 23), (12, 24, 12, 25)),
    "Halloween": ("halloween", (10, 1, 10, 30), (10, 31, 10, 31)),
    "Thanksgiving": ("thanksgiving", (11, 20, 11, 28), None),
    "Valentine's": ("valentine", (2, 7, 2, 13), (2, 14, 2, 14)),
}
PRIME = "20:00:00"
RECENT_YEARS = 10
MIN_PRIME_MOVIES = 8  # recent movies needed for a movie channel's prime time pick
MIN_SEASON = 3  # holiday titles needed for nightly specials
MIN_DAY = {"tv": 12, "movie": 8}  # holiday titles needed for an all-day marathon
TAG = " | "  # schedules and collections this script owns have this in their name

# ErsatzTV enums
FLOOD_ITEM, MULTIPLE_ITEM = "flood", "multiple"
SHUFFLE, MARATHON = 3, 8
GROUP_BY_SHOW = 1
SMART_COLLECTION = 5
FLEXIBLE = 1
DAYS = json.dumps(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"])
MONTH_DAYS = ",".join(str(d) for d in range(1, 32))
MONTHS = ",".join(str(m) for m in range(1, 13))


def main(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    c = db.cursor()

    def one(q, *a):
        return c.execute(q, a).fetchone()

    def cols(t):
        return [r[1] for r in c.execute(f"PRAGMA table_info({t})")]

    def insert(t, d):
        c.execute(f"INSERT INTO {t} ({','.join('[' + k + ']' for k in d)}) VALUES ({','.join('?' * len(d))})", list(d.values()))
        return c.lastrowid

    def clone(t, row, over):
        d = {k: row[k] for k in cols(t) if k != "Id"}
        d.update(over)
        return insert(t, d)

    def smart(name, query):
        row = one("SELECT Id FROM SmartCollection WHERE Name=?", name)
        if row:
            c.execute("UPDATE SmartCollection SET Query=? WHERE Id=?", (query, row[0]))
            return row[0]
        return insert("SmartCollection", {"Name": name, "Query": query})

    def ph(xs):
        return ",".join("?" * len(xs))

    # ---- counts (only used to decide what a channel has enough titles for)
    cutoff = f"{datetime.date.today().year - RECENT_YEARS}-01-01"

    def movie_count(genres, word=None, recent=False):
        q = (f"SELECT COUNT(DISTINCT mm.Id) FROM MovieMetadata mm JOIN Genre g ON g.MovieMetadataId=mm.Id "
             f"WHERE lower(g.Name) IN ({ph(genres)})")
        a = list(genres)
        if word:
            q += " AND (lower(mm.Title) LIKE ? OR lower(mm.Plot) LIKE ?)"
            a += [f"%{word}%"] * 2
        if recent:
            q += " AND mm.ReleaseDate >= ?"
            a.append(cutoff)
        return one(q, *a)[0]

    def episode_count(genres, word):
        q = (f"SELECT COUNT(DISTINCT em.Id) FROM EpisodeMetadata em JOIN Episode e ON e.Id=em.EpisodeId "
             f"JOIN Season s ON s.Id=e.SeasonId JOIN ShowMetadata sm ON sm.ShowId=s.ShowId "
             f"JOIN Genre g ON g.ShowMetadataId=sm.Id WHERE lower(g.Name) IN ({ph(genres)}) "
             f"AND (lower(em.Title) LIKE ? OR lower(em.Plot) LIKE ?)")
        return one(q, *genres, f"%{word}%", f"%{word}%")[0]

    # ---- remove what an earlier run made
    c.execute(f"DELETE FROM ProgramSchedule WHERE instr(Name, ?) > 0", (TAG,))  # cascades items and alternates
    c.execute("DELETE FROM ProgramScheduleItem WHERE StartTime=? AND [Index] > 1 AND ProgramScheduleId IN "
              "(SELECT Id FROM ProgramSchedule)", (PRIME,))

    def add_item(base, psid, index, kind, scid, *, start=None, order=SHUFFLE, count=None, marathon=None):
        over = {
            "ProgramScheduleId": psid, "Index": index, "CollectionType": SMART_COLLECTION, "SmartCollectionId": scid,
            "CollectionId": None, "MultiCollectionId": None, "MediaItemId": None, "PlaylistId": None,
            "SearchQuery": None, "SearchTitle": None, "CustomTitle": None,
            "StartTime": start, "FixedStartTimeBehavior": FLEXIBLE if start else None,
            "PlaybackOrder": order, "MarathonGroupBy": 0, "MarathonShuffleGroups": 0, "MarathonShuffleItems": 0,
            "MarathonBatchSize": None,
        }
        if marathon:
            over.update({"MarathonGroupBy": GROUP_BY_SHOW, "MarathonShuffleGroups": 1, "MarathonBatchSize": marathon})
        iid = clone("ProgramScheduleItem", base, over)
        if kind == FLOOD_ITEM:
            insert("ProgramScheduleFloodItem", {"Id": iid})
        else:
            insert("ProgramScheduleMultipleItem", {"Id": iid, "Count": str(count), "MultipleMode": 0})
        return iid

    def add_alternate(playout_id, psid, index, rng):
        sm, sd, em, ed = rng
        insert("ProgramScheduleAlternate", {
            "PlayoutId": playout_id, "ProgramScheduleId": psid, "Index": index,
            "DaysOfWeek": DAYS, "DaysOfMonth": MONTH_DAYS, "MonthsOfYear": MONTHS,
            "LimitToDateRange": 1, "StartMonth": sm, "StartDay": sd, "StartYear": None,
            "EndMonth": em, "EndDay": ed, "EndYear": None,
        })

    touched = []
    for name in list(TV) + list(MOVIES):
        ch = one("SELECT * FROM Channel WHERE Name=?", name)
        if not ch:
            continue
        po = one("SELECT * FROM Playout WHERE ChannelId=? AND ProgramScheduleId IS NOT NULL", ch["Id"])
        if not po:
            print(f"  {name:<14} no classic schedule, skipped")
            continue
        ps = one("SELECT * FROM ProgramSchedule WHERE Id=?", po["ProgramScheduleId"])
        base = one("SELECT * FROM ProgramScheduleItem WHERE ProgramScheduleId=? ORDER BY [Index] LIMIT 1", ps["Id"])
        if not base or base["CollectionType"] != SMART_COLLECTION or not base["SmartCollectionId"]:
            print(f"  {name:<14} schedule isn't a smart collection, skipped")
            continue
        base_q = one("SELECT Query FROM SmartCollection WHERE Id=?", base["SmartCollectionId"])["Query"]
        tv = name in TV
        genres, block = TV[name] if tv else (MOVIES[name], 1)
        notes = []

        # 1. make sure the all-day item floods, then add prime time
        c.execute("UPDATE ProgramScheduleItem SET StartTime=NULL, FixedStartTimeBehavior=NULL WHERE Id=?", (base["Id"],))
        if tv:
            add_item(base, ps["Id"], 2, MULTIPLE_ITEM, base["SmartCollectionId"], start=PRIME, order=MARATHON,
                     count=block, marathon=block)
            notes.append(f"8 PM: {block} episodes of one show")
        elif movie_count(genres, recent=True) >= MIN_PRIME_MOVIES:
            scid = smart(f"{name}{TAG}Prime Time",
                         f"({base_q}) AND release_date:[{cutoff.replace('-', '')} TO 20991231]")
            add_item(base, ps["Id"], 2, MULTIPLE_ITEM, scid, start=PRIME, count=1)
            notes.append("8 PM: recent movie")

        # 2. holidays
        c.execute("DELETE FROM ProgramScheduleAlternate WHERE PlayoutId=?", (po["Id"],))
        day_alts, season_alts = [], []
        for hol, (word, season, day) in HOLIDAYS.items():
            n = episode_count(genres, word) if tv else movie_count(genres, word)
            if n < MIN_SEASON:
                continue
            scid = smart(f"{name}{TAG}{hol}", f"({base_q}) AND (title:{word}* OR plot:{word}*)")
            got = []
            if day and n >= MIN_DAY["tv" if tv else "movie"]:
                psid = clone("ProgramSchedule", ps, {"Name": f"{name}{TAG}{hol} marathon"[:50]})
                add_item(base, psid, 1, FLOOD_ITEM, scid)
                day_alts.append((psid, day))
                got.append("all-day marathon")
            if season:
                psid = clone("ProgramSchedule", ps, {"Name": f"{name}{TAG}{hol} nights"[:50]})
                add_item(base, psid, 1, FLOOD_ITEM, base["SmartCollectionId"])
                add_item(base, psid, 2, MULTIPLE_ITEM, scid, start=PRIME, count=min(n, block if tv else 1))
                season_alts.append((psid, season))
                got.append("8 PM specials")
            notes.append(f"{hol} ({n}): {', '.join(got)}")
        # day-of marathons win over the season's nightly specials
        for i, (psid, rng) in enumerate(day_alts + season_alts):
            add_alternate(po["Id"], psid, i, rng)

        touched.append(po["Id"])
        print(f"  {name:<14} " + "; ".join(notes))

    # 3. clear the touched playouts so ErsatzTV rebuilds them from now on start (same as Reset Playout)
    for pid in touched:
        for t in ("PlayoutItem", "PlayoutAnchor", "PlayoutProgramScheduleAnchor", "PlayoutHistory", "PlayoutGap",
                  "PlayoutScheduleItemFillGroupIndex", "PlayoutBuildStatus"):
            if one("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", t):
                c.execute(f"DELETE FROM {t} WHERE PlayoutId=?", (pid,))
    db.commit()
    print(f"Done: {len(touched)} channels updated. Start ErsatzTV and it rebuilds their schedules from now.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: cable_schedules.py /path/to/ersatztv.sqlite3")
    main(sys.argv[1])
