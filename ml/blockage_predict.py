"""FloodSense - run a trained blockage model (.tflite). No TensorFlow needed.

VM install:  pip install ai-edge-litert pillow numpy

Use in subscriber.py:
    from blockage_predict import BlockageModel
    model = BlockageModel("blockage_cnn.tflite")       # load once, at startup
    blocked, prob = model.predict_b64(data["image_b64"])

Test from the command line:
    python ml/blockage_predict.py ml/blockage_cnn.tflite some_image.jpg
"""
import base64
import io
import sys

import numpy as np
from PIL import Image

IMG_SIZE = 128


def to_array(img):
    """Same preprocessing for training and prediction."""
    return np.array(img.convert("RGB").resize((IMG_SIZE, IMG_SIZE)), dtype=np.float32)


class BlockageModel:
    def __init__(self, model_path, threshold=0.5):
        from ai_edge_litert.interpreter import Interpreter
        self.threshold = threshold
        self.interpreter = Interpreter(model_path=model_path)
        self.interpreter.allocate_tensors()
        self.input = self.interpreter.get_input_details()[0]["index"]
        self.output = self.interpreter.get_output_details()[0]["index"]

    def predict_image(self, img):
        """PIL image -> (blocked, probability)."""
        self.interpreter.set_tensor(self.input, to_array(img)[None])
        self.interpreter.invoke()
        prob = float(self.interpreter.get_tensor(self.output)[0][0])
        return prob >= self.threshold, prob

    def predict_b64(self, image_b64):
        """Base64 JPEG -> (blocked, probability). Returns (None, None) if the image can't be read."""
        try:
            img = Image.open(io.BytesIO(base64.b64decode(image_b64)))
            return self.predict_image(img)
        except Exception:
            return None, None


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit("usage: python blockage_predict.py MODEL.tflite IMAGE [IMAGE ...]")
    model = BlockageModel(sys.argv[1])
    for path in sys.argv[2:]:
        blocked, prob = model.predict_image(Image.open(path))
        print(f"{'blocked' if blocked else 'clear'} {prob:.3f}  {path}")
