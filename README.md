# Rubik's Cube Solver — two-phase, under par

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/xsrazy/makefun-rubiks-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/xsrazy/makefun-rubiks-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver built for the
[make.fun Rubik's Cube solver bounty](https://make.fun/c/rubiks-cube-solver-01-run-20261129):
one program answers a whole set of 10 scrambled cubes in a single run, in the
half-turn metric, as short as it can find them.

## How it works

Herbert Kociemba's two-phase algorithm, written from scratch in one file
(`main.ts`, Node 22, standard library only):

- **Phase 1** searches for the subgroup `<U, D, R2, F2, L2, B2>` with iterative
  deepening, guided by the flip/slice and twist/slice pruning tables.
- **Phase 2** solves inside the subgroup, guided by the corner/edge permutation
  plus slice permutation and parity tables.
- Unlike the house baseline, which stops at its first solution of at most 22
  moves, this solver **keeps searching after its first solution** and returns
  the shortest total it finds within a fixed node budget (25M nodes per cube),
  so the answer is the best two-phase solution the budget reaches.

The search counts nodes, never the wall clock, so two runs on the same set
write byte-identical outputs. The whole set of 10 cubes takes about 15 seconds
on one CPU, inside the 60-second wall with a wide margin.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `/input/<id>/cube.txt` (a 54-letter facelet string per instance) and
writes `/output/<id>/solution.txt` (moves separated by spaces, each `U`, `U2`
or `U'` style, one move per face turn in the half-turn metric).

## Practice score

On the kit's practice set (10 cubes, par 14-16):

| | score | mean length |
| --- | --- | --- |
| House baseline (two-phase 1.0.0) | 564,967 | 21.7 moves |
| This solver | **662,198** | 19.5 moves |

Every instance answered, all 10 solutions valid.
