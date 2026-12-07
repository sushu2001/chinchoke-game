# SPEC.md — Chinchoke (5×5 Board Game)

## 1. Overview
**Chinchoke** is a 2–4 player digital implementation of the traditional 5×5 Indian board game played with 4 tamarind (*imli*) seeds.

## 2. Core Rules Implemented
- **5×5 Matrix:** Safe cells (`X`) at `(4,2)`, `(2,4)`, `(0,2)`, `(2,0)`, and center destination `(2,2)`.
- **Movement:** Counter-clockwise outer ring (Steps `0–15`), clockwise inner ring (Steps `16–23`), finishing at `(2,2)` (Step `24`).
- **4 Imli Seeds:** Values `[1, 2, 3, 4, 8]` (0 whites = `8`; 1–4 whites = `1–4`).
- **Roll Banking & 3-in-a-Row Forfeit:** Rolling `4` or `8` banks the roll and grants an extra roll. Three consecutive `4`/`8` rolls forfeit the turn.
- **No Voluntary Skipping + Accumulated Total:** Players must play legal moves and can spend banked rolls individually or as an accumulated total on one token.
- **Kill Ticket Rule:** Tokens cannot enter the inner matrix (`step >= 16`) until the player has captured at least one opponent token.
- **Single-Token Capture & Dissolved Kill:** Capturing sends 1 opponent token back to start (`step = 0`) and grants a bonus roll. If all 4 of a victim's tokens are back at start, their Kill Ticket is dissolved.
- **Inner-Ring Overshoot Choice:** When overshooting `(2,2)`, players may loop in the inner ring or click **Hold Position** to wait for an exact roll.
