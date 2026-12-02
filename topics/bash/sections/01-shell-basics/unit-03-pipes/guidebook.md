# Pipes and one-liners

## The pipe

`a | b` sends the output of `a` into `b`. Nothing is printed in between.

```bash
printf 'cat\ndog\ncow\n' | grep c
```

- `printf` prints text; `\n` starts a new line.
- A line ending in `|` carries the pipeline on to the next line.

## Filtering and counting

| Command | What it does |
|---|---|
| `grep word file` | lines that contain `word` |
| `grep -i` | ignore upper and lower case |
| `grep -v` | lines that do **not** match |
| `grep -c` | how many lines match |
| `wc -l` | count lines |
| `head -n 3` | first 3 lines (10 without `-n`) |
| `tail -n 3` | last 3 lines (10 without `-n`) |

```bash
printf 'Tea\ncoffee\ntea\n' | grep -ic tea
```

## Sorting and repeats

| Command | What it does |
|---|---|
| `sort` | A to Z, comparing text (`10` before `9`) |
| `sort -n` | by number |
| `sort -r` | reverse order |
| `uniq` | drops a line that repeats the one just before it |
| `uniq -c` | puts a count in front of each group |

`uniq` only sees repeats that are next to each other, so `sort` first:

```bash
printf 'b\na\nb\n' | sort | uniq
```

## Fields and characters

- `cut -d ',' -f 2` splits each line at `,` and keeps the 2nd field.
- `tr 'a-z' 'A-Z'` swaps characters; `tr -d '!'` deletes them; `tr -s ' '` squeezes repeated spaces.

```bash
echo 'ana,32,perth' | cut -d ',' -f 3 | tr 'a-z' 'A-Z'
```

## A one-liner: most common word

```bash
echo 'the cat saw the dog' > words.txt
tr ' ' '\n' < words.txt |
  sort |
  uniq -c |
  sort -rn |
  head -n 1
```

One word per line, group the repeats, count them, biggest count first, keep the top line.

## Exit status and chaining

Every command ends with an **exit status**: `0` means success, anything else means failure. `$?` holds the last one. `grep` fails when nothing matches.

| Joiner | Runs the next command |
|---|---|
| `a ; b` | always |
| `a && b` | only if `a` succeeded |
| `a \|\| b` | only if `a` failed |

```bash
mkdir logs && echo "made logs"
cd nope 2>/dev/null || echo "no such folder"
```

- Only `|` passes data along. `;`, `&&` and `||` just decide whether the next command runs.
- In `a && b || c`, `c` also runs if `b` fails.
