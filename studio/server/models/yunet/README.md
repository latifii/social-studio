# YuNet

The local caption placement service runs the [OpenCV Zoo YuNet face detector](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) via ONNX Runtime. The model is distributed under the [MIT license](./LICENSE).

- [Original ONNX weights](https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx)
- SHA-256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`

The server samples up to 32 frames per clip and analyzes each still once. It caches the vertical face ranges by episode and asset digest. Bump the cache version in `face-placement.ts` when changing the model or the sampling algorithm. A per-scene manual selection takes precedence over the suggested placement.
