"""FloodSense - train a CNN drainage blockage classifier (blocked / clear).

Put images in:   ml/data/blocked/   and   ml/data/clear/
Install:         pip install tensorflow scikit-learn pillow
Train:           python ml/blockage_cnn.py                      -> ml/blockage_cnn.tflite
                 python ml/blockage_cnn.py my_model_v2.tflite   -> ml/my_model_v2.tflite
Predict:         see blockage_predict.py
"""
import glob
import os
import sys

import numpy as np
from PIL import Image

from blockage_predict import IMG_SIZE, to_array

HERE = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(HERE, "data")
CLASSES = ["clear", "blocked"]      # label 0 = clear, 1 = blocked
EPOCHS = 20

model_name = sys.argv[1] if len(sys.argv) > 1 else "blockage_cnn.tflite"
MODEL_PATH = os.path.join(HERE, model_name)

import tensorflow as tf
from tensorflow.keras import layers, models
from sklearn.model_selection import train_test_split
from sklearn.metrics import classification_report, confusion_matrix

# 1. Load data
X, y = [], []
for label, name in enumerate(CLASSES):
    for path in glob.glob(os.path.join(DATA_DIR, name, "*")):
        try:
            X.append(to_array(Image.open(path)))
            y.append(label)
        except Exception:
            print("skipped", path)
X, y = np.array(X), np.array(y)
print(f"Loaded {len(X)} images: {np.sum(y == 0)} clear, {np.sum(y == 1)} blocked")

# 2. Split data: 80% train, 20% test
X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, stratify=y, random_state=42)

# 3. Build CNN
model = models.Sequential([
    layers.Input((IMG_SIZE, IMG_SIZE, 3)),
    layers.Rescaling(1 / 255),
    layers.RandomFlip("horizontal"),         # augmentation, only active during training
    layers.RandomRotation(0.1),
    layers.Conv2D(32, (3, 3), activation="relu", padding="same"),
    layers.MaxPooling2D((2, 2)),
    layers.Conv2D(64, (3, 3), activation="relu", padding="same"),
    layers.MaxPooling2D((2, 2)),
    layers.Conv2D(64, (3, 3), activation="relu", padding="same"),
    layers.MaxPooling2D((2, 2)),
    layers.Flatten(),
    layers.Dense(64, activation="relu"),
    layers.Dropout(0.5),
    layers.Dense(1, activation="sigmoid"),   # probability of "blocked"
])
model.compile(optimizer="adam", loss="binary_crossentropy", metrics=["accuracy"])

# 4. Train
model.fit(X_train, y_train, epochs=EPOCHS, batch_size=32, validation_split=0.2, verbose=2)

# 5. Test
loss, acc = model.evaluate(X_test, y_test, verbose=0)
print(f"\nTest accuracy: {acc:.3f}")
y_pred = (model.predict(X_test, verbose=0).ravel() >= 0.5).astype(int)
print(confusion_matrix(y_test, y_pred))
print(classification_report(y_test, y_pred, target_names=CLASSES, zero_division=0))

# 6. Export to TFLite for the subscriber
with open(MODEL_PATH, "wb") as f:
    f.write(tf.lite.TFLiteConverter.from_keras_model(model).convert())
print("Saved", MODEL_PATH)
