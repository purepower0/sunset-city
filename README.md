# Sunset City

An open-world crime game set in an original sunny West Coast city. It runs in the browser, so there's nothing to install.

**Status:** early build, phase 1 (city, walking, driving, traffic, pedestrians). See [docs/TECH.md](docs/TECH.md) for the plan.

## Controls
| Key | Action |
|---|---|
| W A S D | Walk / drive |
| Mouse | Look (click the game to capture the mouse) |
| Shift | Sprint |
| Space | Jump / handbrake |
| F | Enter / exit vehicle (works on traffic too) |
| R | Flip your car when it's upside down |
| Esc | Menu and graphics quality |

## Run locally
```
npm install
npm run dev
```
Then open the address it prints.

## Deploy
Every push to `main` builds the game and publishes it to GitHub Pages (see `.github/workflows/deploy.yml`).

## Credits
See [CREDITS.md](CREDITS.md).
