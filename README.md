# EX3D Tree Lab

High-resolution procedural plants in the browser: broadleaf trees grown year by year, conifers, palms, canes, shrubs, grasses and
lawn plants, each with its far-away stand-in (an impostor photographed from the mesh) and the tools to judge one against the other.
Plain script files on three.js, no build step.

The lab is the workbench where the vegetation of [EX3D Studio](https://www.ex3d.com/studio/) is tuned. This repository holds the lab
and the 50 scripts it runs on, nothing else of the app.

**Live:** https://www.ex3d.com/treelab/

## Films

Click a preview for the full film (with sound).

[![The lab in 88 seconds: 2D drawing, 3D view, wind, growth, groups, level by size on screen, impostor overlays](media/film1.webp)](https://www.ex3d.com/treelab/treelab-showcase.mp4)

**The lab in 88 seconds**: 2D drawing · 3D view · wind · growth · groups · level by size on screen · impostor overlays

[![Ground cover and every species, 150 seconds: looks, scale, amount, wind, far grass, walk, time of day, 104 species](media/film2.webp)](https://www.ex3d.com/treelab/treelab-ground-species.mp4)

**Ground cover and every species, 150 seconds**: 11 looks · from a blade to a field · amount · wind · far grass · walk · time of day · all 104 species

## Run it

Any static file server from the repository's folder, for example:

    python -m http.server 8080

then open http://localhost:8080/ in a current Chromium browser (WebGL 2; the Trace button needs WebGPU). Opening index.html from the
disk does not work: the page loads workers and textures.

## What is in it

| Panel | What it does |
|---|---|
| Plant | species, seed, height, leaves; **age · pruning · habit**: a broadleaf's own growth parameters as sliders, the tree regrows on a change; a device tier with fewer, larger leaves; **Load model…** takes your own .glb as a species |
| View · season · wind | Shaded / Parts / Skeleton / **2D** (elevation + plan drawn to one scale); detail Tree / Impostor / Auto; the tree at a set height on screen; wind 0–25 m/s with gusts; six seasons; branch, under and edge-on views |
| Impostor | Tree \| Impostor under one camera and one light, Blink (swapped in place); what the impostor's pixels hold: Lit, Albedo, Normal, Depth, Frames (the weight of the 3 photographs blended), Coverage; bake size and grid; **Measure** / **Find hand-over**: the size on screen from which the impostor passes for the tree |
| Forest test | 100 / 400 / 1600 plants, 1–8 seeds, each drawn as the tree or its impostor by its own height on screen; highlight impostors; **All species** side by side |
| Field · ground cover | the ground cover on a square of 10–300 m: blades near, photographs far, a walk at eye height, time of day |
| Near tree · thinning | the near tree thinned by the size of a leaf on screen |
| Calibration | a verdict and settings per plant, kept in the browser, exported as a table |
| tracer | the same meshes through a WebGPU path tracer |

Every level of detail is chosen by size on screen, never by distance.

## From the console

    HiresLab.grow({ species: 'oak', seed: 5 })
    HiresLab.habit({ age: 25, lift: 3 })      // null = back to the species' own
    HiresLab.mode('2d')                        // 'shaded' | 'parts' | 'skel' | '2d'
    HiresLab.wind({ speed: 8, dir: 30, gusts: 0.3 })
    HiresLab.season('autumn')
    HiresLab.lod('auto'); HiresLab.onScreen(100)
    await HiresLab.imp.bake(); HiresLab.imp.view('split'); HiresLab.imp.set({ dbg: 2 })
    await HiresLab.forest(400, { seeds: 3 })

`shot`, `strip`, `levels` and `survey` write image sheets to a small save server of the EX3D workshop (127.0.0.1:8097) that is not part
of this repository; without it they fail and nothing else is affected.

## Layout

    index.html        the page and its controls
    lab/              the lab itself (hires.js) and two helpers of the tracer lab
    js/model/         the plants: growers, species, levels, lawn
    js/render/        meshes, materials, impostors, wind, sun and sky, grass, the tracer (js/render/pt/)
    vendor/           three.js builds and glTF decoders (their own licences)
    textures/         bark, leaves, palm parts, grass cards (see CREDITS.md)

The scripts are the app's own, as they are: comments name files of the app that are not here.

## Licence

MIT for the code (LICENSE). Third-party code and the textures keep their own terms: CREDITS.md.
