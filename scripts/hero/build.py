"""Build the About page hero images from the original photo.

Writes the photo and a matching transparent cutout of the ferry. The page stacks
photo, name and cutout, so the name sits in the fog behind the ferry's masts.

    python3 -m pip install numpy pillow scipy
    python3 scripts/hero/build.py path/to/IMG_6349.jpg
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ASSETS = Path(__file__).resolve().parents[2] / 'src' / 'assets'
SIZE = (2048, 1365)
# The masts, antennas and wheelhouses: the only part the name can overlap.
BOX = (300, 570, 706, 740)
CLEAR, SOLID = 15, 45  # color distance from the fog where the rigging turns solid
# The pale wheelhouses, funnel and upper decks are too close to the fog's color
# to find by distance, so they are outlined by hand.
SHAPES = (
    [(355, 662), (469, 660), (470, 698), (355, 698)],
    [(535, 658), (571, 657), (573, 667), (641, 667), (640, 698), (520, 698), (532, 688)],
    [(312, 696), (683, 696), (683, 740), (308, 740)],
)


def smoothstep(value, low, high):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def cutout(photo):
    """Return the photo with an alpha channel that keeps only the top of the ferry."""
    pixels = np.asarray(photo.crop(BOX)).astype(float)
    h, w, _ = pixels.shape
    y, x = np.mgrid[0:h, 0:w]
    x, y = x / w, y / h
    terms = np.stack([x**i * y**j for i in range(4) for j in range(4 - i)], -1)

    solid = Image.new('L', (w * 4, h * 4))
    for shape in SHAPES:
        ImageDraw.Draw(solid).polygon([((px - BOX[0]) * 4, (py - BOX[1]) * 4) for px, py in shape], fill=255)
    solid = np.asarray(solid.resize((w, h), Image.LANCZOS)) / 255

    # Fit the smooth fog, dropping the ferry on each pass.
    fog = ndimage.maximum_filter(solid, 9) < .01
    for limit in (40, 20, 10):
        fit, *_ = np.linalg.lstsq(terms[fog], pixels[fog], rcond=None)
        model = terms @ fit
        distance = np.linalg.norm(pixels - model, axis=-1)
        fog = (distance < limit) & (solid < .01)

    alpha = np.maximum(smoothstep(distance, CLEAR, SOLID), solid)
    # Remove fog color from soft edges so they don't glow against the dark name.
    a = np.maximum(alpha, .08)[..., None]
    subject = np.clip((pixels - (1 - a) * model) / a, 0, 255)
    result = np.zeros((SIZE[1], SIZE[0], 4), np.uint8)
    result[BOX[1]:BOX[3], BOX[0]:BOX[2]] = np.dstack([subject, alpha * 255]).round()
    return Image.fromarray(result, 'RGBA')


def main():
    photo = Image.open(sys.argv[1]).convert('RGB')
    if photo.size != SIZE:
        sys.exit(f'Expected a {SIZE[0]} x {SIZE[1]} photo, because the outlines use its pixels.')
    photo.save(ASSETS / 'ferry.webp', quality=86, method=6)
    cutout(photo).save(ASSETS / 'ferry-cutout.webp', quality=86, method=6)


if __name__ == '__main__':
    main()
