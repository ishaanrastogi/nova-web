Third-party files hosted with HyperDrive (so no outside site can change the code that runs next to the camera):
- leaflet/ — Leaflet 1.9.4 (BSD-2-Clause), from unpkg.com/leaflet@1.9.4/dist
- mediapipe/ — @mediapipe/tasks-vision 0.10.35 (Apache-2.0), from cdn.jsdelivr.net (vision_bundle.mjs + wasm/)
- models/ — MediaPipe models (Apache-2.0) from storage.googleapis.com/mediapipe-models: EfficientDet-Lite0 and Lite2 (float16), Face Landmarker
To update: download the new versions to the same paths and bump the version in vision.js comments.
