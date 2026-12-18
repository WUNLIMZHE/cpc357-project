"""FloodSense - fine-tune MobileNetV2 as a drainage blockage classifier (blocked / clear).

Put images in:   ml/data/blocked/   and   ml/data/clear/   (any file names)
Install:         pip install tensorflow scikit-learn pillow
Train:           python ml/blockage_mobilenet.py                    -> ml/blockage_mobilenet.tflite
                 python ml/blockage_mobilenet.py my_model.tflite    -> ml/my_model.tflite
Predict:         see blockage_predict.py (same input and output as blockage_cnn.tflite)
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
EPOCHS = 10                         # per stage

model_name = sys.argv[1] if len(sys.argv) > 1 else "blockage_mobilenet.tflite"
MODEL_PATH = os.path.join(HERE, model_name)

import tensorflow as tf
from tensorflow.keras import layers, models
from sklearn.model_selection import train_test_split
from sklearn.utils.class_weight import compute_class_weight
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

# 2. Split data at random: 70% train, 15% validation, 15% test (same clear/blocked mix in each)
X_train, X_rest, y_train, y_rest = train_test_split(X, y, test_size=0.3, stratify=y, random_state=42)
X_val, X_test, y_val, y_test = train_test_split(X_rest, y_rest, test_size=0.5, stratify=y_rest,
                                                random_state=42)
print(f"Train {len(y_train)}, val {len(y_val)}, test {len(y_test)} images "
      f"({np.sum(y_train == 0)} clear, {np.sum(y_train == 1)} blocked in train)")

# fewer blocked images, so each one counts more
weights = dict(enumerate(compute_class_weight("balanced", classes=np.array([0, 1]), y=y_train)))

# augmentation on the training data only (kept out of the model so it converts to TFLite)
augment = models.Sequential([
    layers.RandomFlip("horizontal"),
    layers.RandomRotation(0.05),
    layers.RandomZoom(0.1),
    layers.RandomBrightness(0.1),
])
train_ds = (tf.data.Dataset.from_tensor_slices((X_train, y_train))
            .shuffle(len(X_train)).batch(32)
            .map(lambda x, y: (augment(x, training=True), y)))

# 3. Build model: MobileNetV2 pre-trained on ImageNet, with a new blocked/clear head
base = tf.keras.applications.MobileNetV2(input_shape=(IMG_SIZE, IMG_SIZE, 3), include_top=False,
                                         weights="imagenet")
base.trainable = False

inputs = layers.Input((IMG_SIZE, IMG_SIZE, 3))          # raw 0-255 pixels, as to_array gives
x = layers.Rescaling(1 / 127.5, offset=-1)(inputs)      # MobileNetV2 expects -1..1
x = base(x, training=False)                             # keep its BatchNorm statistics fixed
x = layers.GlobalAveragePooling2D()(x)
x = layers.Dropout(0.3)(x)
outputs = layers.Dense(1, activation="sigmoid")(x)      # probability of "blocked"
model = models.Model(inputs, outputs)

stop = tf.keras.callbacks.EarlyStopping(patience=3, restore_best_weights=True)

# 4. Train stage 1: only the new head
model.compile(optimizer=tf.keras.optimizers.Adam(1e-3), loss="binary_crossentropy", metrics=["accuracy"])
model.fit(train_ds, validation_data=(X_val, y_val), epochs=EPOCHS, class_weight=weights,
          callbacks=[stop], verbose=2)

# 5. Train stage 2: also the last 30 layers of MobileNetV2, with a small learning rate
base.trainable = True
for layer in base.layers[:-30]:
    layer.trainable = False
model.compile(optimizer=tf.keras.optimizers.Adam(1e-5), loss="binary_crossentropy", metrics=["accuracy"])
model.fit(train_ds, validation_data=(X_val, y_val), epochs=EPOCHS, class_weight=weights,
          callbacks=[stop], verbose=2)

# 6. Test
loss, acc = model.evaluate(X_test, y_test, verbose=0)
print(f"\nTest accuracy: {acc:.3f}")
y_pred = (model.predict(X_test, verbose=0).ravel() >= 0.5).astype(int)
print(confusion_matrix(y_test, y_pred))
print(classification_report(y_test, y_pred, target_names=CLASSES, zero_division=0))

# 7. Export to TFLite for the subscriber (quantized: about 4x smaller)
converter = tf.lite.TFLiteConverter.from_keras_model(model)
converter.optimizations = [tf.lite.Optimize.DEFAULT]
with open(MODEL_PATH, "wb") as f:
    f.write(converter.convert())
print("Saved", MODEL_PATH)
