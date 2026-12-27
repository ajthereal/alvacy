# Piano Quest storybook site (source)

Source for alvacy.com/playpianoquest. `src/main.js` is bundled with three.js into `playpianoquest/app.js`.

    npm install
    npx esbuild src/main.js --bundle --minify --format=esm --target=safari15 --outfile=../../playpianoquest/app.js

`build-assets.mjs` copies the game art from a checkout of ajthereal/piano-quest (it expects the game's `assets/` one folder up);
the copied art already sits in `playpianoquest/assets/`, so only run it when the game art changes.
