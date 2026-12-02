# Redirection

## Output into files

```bash
echo "one" > list.txt    # write, replacing what was there
echo "two" >> list.txt   # add to the end
cat list.txt
```

- `>` sends a command's output into a file. It creates the file if needed and **empties it first**.
- `>>` adds to the end of the file and keeps what was there.
- The shell sets up the redirect before the command runs, so `ls > files.txt` lists `files.txt` too.

## Two output streams

| Stream | Number | Holds |
|---|---|---|
| stdout | 1 | normal output |
| stderr | 2 | error messages |

Both appear on the screen, but they are separate. `>` is short for `1>`, so it only moves stdout.

```bash
echo "hello" > hello.txt
cat hello.txt nope.txt 2> errors.txt   # "hello" on screen, the error in the file
cat errors.txt
```

- `2>` sends stderr into a file.
- `/dev/null` throws away anything written to it: `2> /dev/null` hides errors, `> /dev/null` hides normal output.

## Both streams together

```bash
echo "hello" > hello.txt
cat hello.txt nope.txt > all.txt 2>&1
cat all.txt
```

- `2>&1` sends stderr to wherever stdout is going **at that moment**. The `&` means `1` is a stream, not a file.
- Redirections are read left to right, so order matters:
  - `> out.txt 2>&1`: both go into `out.txt`.
  - `2>&1 > out.txt`: errors go to the screen, only stdout goes into `out.txt`.
- In Bash, `&> out.txt` is a shortcut for `> out.txt 2>&1`.

## Input

```bash
echo "milk" > shopping.txt
cat < shopping.txt          # a file into stdin
cat <<< "Hello from stdin"  # some text into stdin
```

- Commands read from **stdin** when they aren't given a file. `<` connects a file to stdin.
- With `<`, the shell opens the file. If it's missing, the error comes from the shell (`main.sh: line 1: ...`), and the command doesn't run.
- `<<<` is a here-string: it sends the text itself, with a newline added. `cat <<< notes.txt` prints `notes.txt`, not the file's contents.

| Write this | To do this |
|---|---|
| `cmd > f` | stdout into `f`, replacing it |
| `cmd >> f` | stdout onto the end of `f` |
| `cmd 2> f` | stderr into `f` |
| `cmd > f 2>&1` or `cmd &> f` | both into `f` |
| `cmd 2> /dev/null` | hide errors |
| `cmd < f` | `f` into stdin |
| `cmd <<< "text"` | the text into stdin |

Read more: Bash manual, Redirections (`man bash`, then search for REDIRECTION).
