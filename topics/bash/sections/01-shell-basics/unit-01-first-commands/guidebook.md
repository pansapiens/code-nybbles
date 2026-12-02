# First commands

## The shell

- A **terminal** is the window you type in. The **shell** (here, Bash) reads each line and runs it.
- The **prompt**, often ending in `$`, means the shell is ready. Tutorials show it, but you don't type it.
- The first word is the **command**. The words after it are **arguments**, separated by spaces.
- **Options** start with `-` and change what a command does, like `ls -a`.
- Quotes keep text together as one argument, spaces and all.

```bash
echo Hello,    world
echo "Hello,    world"
echo -n "No new line... "
echo done
```

## Looking around

| Command | What it does |
|---|---|
| `pwd` | prints the working directory |
| `ls` | lists what's in the working directory |
| `ls docs` | lists what's in `docs` |
| `ls -a` | lists hidden files too (names starting with `.`) |
| `cat file.txt` | prints what's inside a file |

## Paths

- An **absolute** path starts with `/`: `/home/learner/docs`.
- A **relative** path starts from where you are: `docs`, `docs/notes.txt`.
- `..` is the directory above, `.` is this directory and `~` is your home directory.
- `cd path` moves you there. `cd` on its own takes you home.

```bash
mkdir -p music/jazz
cd music/jazz
cd ..
pwd
cd
```

## Making, copying, moving and deleting

| Command | What it does |
|---|---|
| `mkdir name` | makes a directory |
| `mkdir -p a/b/c` | makes every missing directory along the path |
| `touch name` | makes an empty file |
| `cp from to` | copies a file (`cp -r` for a directory) |
| `mv from to` | moves or renames a file or directory |
| `rm name` | deletes a file (`rm -r` for a directory) |

`rm` has no recycle bin and no undo. Check the names before you press Enter.

```bash
touch essay.txt
cp essay.txt backup.txt
mv essay.txt final.txt
mkdir old
mv backup.txt old
rm -r old
ls
```

## Reading errors

Errors say who complained, about what, and why:

```text
cat: notes.txt: No such file or directory
bash: lss: command not found
```

Check the spelling, then use `pwd` and `ls` to see where you are and what's there.

## Getting help

- `man ls` opens the manual for `ls`. Scroll with Space or the arrow keys, search with `/`, quit with `q`.
- `ls --help` prints a short summary of the options.
- `help cd` explains commands built into Bash, like `cd`.
