# Credits and licences

## Code

- `js/`, `lab/`, `index.html`: EX3D (FE3O4 S.A.S.), MIT, see LICENSE.
- `vendor/three-r186/render-path.js`: three.js r186 (MIT, `vendor/three-r186/LICENSE`) bundled with three-gpu-pathtracer 0.0.24 and
  three-mesh-bvh 0.9.15 (MIT, Garrett Johnson, `LICENSE-pathtracer`, `LICENSE-mesh-bvh`).
- `vendor/three/three.min.js`: three.js (MIT, `vendor/three/LICENSE`).
- `vendor/decoders/meshopt_decoder.js`: meshoptimizer's decoder (MIT, Arseny Kapoulkine).
- `vendor/decoders/draco_decoder_gltf.js`: Draco's glTF decoder (Apache License 2.0, Google).

## Textures

Each folder's own `CREDITS.txt` is the record; in short:

- `textures/foliage/`, `textures/bark/`: leaf atlases and bark from ambientCG.com, CC0 1.0; the lily pad is an image of EX3D's own.
- `textures/grass/`: weed, flower and clover cards from Poly Haven models, CC0 1.0; the blade strips and the rest are EX3D's own.
- `textures/ground/`: rock from ambientCG.com, CC0 1.0.
- `textures/palm/`: generated for EX3D by its owner; published here with the code.
- `textures/trees/`: the bark of birch, oak, pine and willow: Bark014, Bark012, Bark007 and Bark004 from ambientCG.com, CC0 1.0
  (stand-ins for the workshop's own bark photographs, which are not part of this repository).

## Technique

The impostors are grids of photographs of the mesh on a hemi-octahedral layout, blended three at a time with a depth reprojection
(`js/render/treeimpostor.js`). The code is EX3D's own; it was written after studying, with thanks:

- SmartImposter and SmartImposter-WebGPU by SamG-Coder (MIT), https://github.com/SamG-Coder/SmartImposter-WebGPU : the yardstick for
  forests of high-resolution trees and for the hand-over between a mesh and its impostor.
- Godot-Octahedral-Impostors by wojtekpil (MIT), https://github.com/wojtekpil/Godot-Octahedral-Impostors : albedo + normal + depth
  atlases, the hemi-octahedral grid for foliage, depth-based frame blending.

The reference trees the lab was compared with while it was built are Poly Haven models (CC0); they are not in this repository.
