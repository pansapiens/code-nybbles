# Background jobs

## Foreground and background

- A command runs in the **foreground** by default: the shell waits for it to finish.
- Put **`&`** at the end to run it in the **background**. The shell carries on at once.
- **`wait`** pauses until all background jobs have finished. Use it before anything that needs their results, and before a script ends.

```bash
sleep 0.2 && echo late &
echo early
wait
echo done
```

This prints `early`, `late`, `done`.

- `&` ends a command, like `;`, so `sleep 1 & echo hi` is fine. `sleep 1 &;` is a syntax error.
- A background job's output still goes to the terminal. Redirect it (`> log.txt`) to keep things tidy.

## Keeping track

| Name | What it is |
|---|---|
| `$!` | PID (process ID) of the most recent background job |
| `jobs` | lists this shell's unfinished jobs, with job numbers |
| `%1` | job number 1 |
| `wait $!` / `wait %1` | wait for one job; returns that job's exit status |

```bash
ls nowhere > /dev/null 2>&1 &
pid=$!
wait "$pid" || echo ls failed
```

- Save `$!` straight away (`pid=$!`, no spaces): the next `&` replaces it.
- `kill %1` and `kill 1` differ: with `%` it's a job number, without it's a PID.

## Pause, resume and stop

| Key or command | What it does |
|---|---|
| Ctrl-C | interrupts the foreground command (usually stops it) |
| Ctrl-Z | pauses the foreground command; it becomes a stopped job |
| `bg` | resumes a stopped job in the background |
| `fg` | brings a job to the foreground |
| `kill %1` | asks job 1 to stop |

```bash ignore
# Typed in a terminal; scripts have no job control.
sleep 100      # oops, forgot the &
# press Ctrl-Z
bg             # carry on in the background
fg %1          # bring it back
```

- `fg` and `bg` with no number use the job marked `+` in `jobs`.
- In a script, `fg` and `bg` fail with `no job control`. Use `&` and `wait` there.

## nohup

Closing the terminal sends a *hangup* signal that stops its jobs. `nohup` ignores it. You still need `&`:

```bash ignore
# Not run: there is no backup.sh here.
nohup ./backup.sh > backup.log 2>&1 &
```

Read more: Bash manual "Job Control Basics" · `help jobs`, `help wait` · `man nohup`
