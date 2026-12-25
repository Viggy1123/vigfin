# ErsatzTV cable schedules

`cable_schedules.py` gives the ErsatzTV channels that feed Vigfin's Live TV a cable-style week:

- **Prime time at 8 PM.** TV channels play a block of back-to-back episodes of one show (4 on Sitcoms and Cartoons, 3 on Reality TV, 2 on dramas). Movie channels play a movie from the last 10 years, when the genre has at least 8. The block starts when the show before it ends, so nothing is cut off.
- **Holiday marathons, every year.** Christmas (8 PM specials Dec 1 to 23, all day Dec 24 and 25), Halloween (Oct 1 to 30, all day Oct 31), Thanksgiving (Nov 20 to 28), Valentine's (Feb 7 to 13, all day Feb 14). A channel only gets a holiday when its genre has enough titles with the holiday in the title or description (3 for specials, 12 episodes or 8 movies for all day).

Everything it creates has ` | ` in its name, and running it again rebuilds it from scratch. It only touches the channels named at the top of the script.

On the server, after `git pull` in `~/docker/vigfin`:

```
bash ~/docker/vigfin/tools/ersatztv/cable-schedules.sh
```

It stops ErsatzTV, backs up the database next to it (`.bak-cable-<date>`), applies the changes, clears the touched channels' schedules so they rebuild from now, and starts ErsatzTV again. To undo, stop ErsatzTV and copy the backup over `ersatztv.sqlite3`.
