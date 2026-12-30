# Eggbeater Mastery — Interactive Tutorial & Biomechanics Lab

**Live Site:** https://daltonlim.github.io/eggbeater/

![Underwater Eggbeater Kick Loop](assets/eggbeater-front-loop.gif)

An in-depth, interactive tutorial website for learning and mastering the **eggbeater kick** for treading water and water polo, built from extracted key frames and underwater motion studies of two instructional videos:

1. **[How to Eggbeater and Tread Water for Beginners](https://www.youtube.com/watch?v=8KmcG7-RmDI)** — *Shaquatics Water Polo (David Farkas)*
2. **[How to Tread Water in Swimming: The Eggbeater](https://www.youtube.com/watch?v=ebm2vLAjoEI)** — *iSportdotcom*

## What’s Inside

- **60fps Dual-View Biomechanical Animator (`animator.js`)**:
  - **Front Underwater View**: Articulated swimmer showing high seated knees, ankle dorsiflexion (flexed vs. pointed), hydrodynamic upward lift vectors, figure-8 forearm sculling, and realistic waterline stability / head-bobbing physics.
  - **Bird's-Eye Orbital Map & Live Lift Waveform**: Synchronized top-down view of **Right Foot Counter-Clockwise** & **Left Foot Clockwise** (`Back → Outside → Front → Inside`) with a real-time lift waveform proving why alternating kicks eliminate the breaststroke sink gap.
  - **Interactive Controls**: Play/Pause, ±15° stepping, phase scrubber (`0°–360°`), slow-motion speed slider, mode toggles (`Eggbeater`, `Vertical Breaststroke`, `Right Only`, `Left Only`), and live mistake simulators (`Low Knees`, `Pointed Feet`, `Feet Together`).
- **Real Underwater Footage Frame-by-Frame Motion Study**:
  - 48 extracted HD underwater frames (24 Front Full-Body + 24 Side Profile) with interactive filmstrip scrubbing, variable speed playback, coaching annotations, and downloadable looped animated GIFs (`assets/eggbeater-front-loop.gif` and `assets/eggbeater-side-loop.gif`).
- **6-Stage Progressive Learning Curriculum** with browser-saved mastery tracking:
  1. Dryland Chair / Diving Block Coordination
  2. Pool Steps 3-Step Mechanics & Ankle Dorsiflexion
  3. Pool-Edge Calf-Deep Water Pressure Feel
  4. Supine Back-Float Visual & Single-Leg Isolation Drills
  5. The 2 + 10 Transition (Back → Vertical)
  6. Deep-End Wall Release & Forearm Sculling
- **20 Annotated Key Frames** with category/source filtering, keyboard-navigable lightbox modal, and exact YouTube timestamp deep-links.
- **4 Common Beginner Mistakes Matrix** with side-by-side wrong/right frames and one-click simulator hooks.
- **4-Session Beginner Pool Plan & 6-Question Biomechanics Self-Check Quiz**.

## Running Locally

Because the site uses native ES modules (`<script type="module">`), serve the directory over HTTP:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.
