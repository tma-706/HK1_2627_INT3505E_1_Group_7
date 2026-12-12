import unittest
import numpy as np
import cv2
from PIL import Image, ImageDraw
from redaction_service.card_electronics import contact_chips, contactless_marks


def contains(polygons, point):
    return any(cv2.pointPolygonTest(np.asarray(p, np.float32), point, False) >= 0 for p in polygons)


def chip_image(color=(190, 160, 85), turn=False):
    image = Image.new('RGB', (500, 340), 'white')
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((180, 130, 280, 205), radius=12, fill=color, outline='#444444', width=2)
    for y in (154, 180):
        draw.line((182, y, 278, y), fill='#333333', width=2)
    draw.line((228, 132, 228, 203), fill='#333333', width=2)
    return image.transpose(Image.Transpose.ROTATE_90) if turn else image


class CardElectronicsTests(unittest.TestCase):
    def test_gold_and_silver_contacts_are_detected_without_card_category(self):
        for color in ((190, 160, 85), (180, 183, 186)):
            with self.subTest(color=color):
                self.assertTrue(contains(contact_chips(chip_image(color)), (230, 165)))

    def test_rotated_contacts_are_detected(self):
        self.assertTrue(contains(contact_chips(chip_image(turn=True)), (165, 269)))

    def test_plain_gold_logo_and_blank_image_are_not_contacts(self):
        image = Image.new('RGB', (500, 340), 'white')
        ImageDraw.Draw(image).rounded_rectangle((180, 130, 280, 205), radius=12, fill=(190, 160, 85))
        self.assertEqual(contact_chips(image), [])
        self.assertEqual(contact_chips(Image.new('RGB', (500, 340), 'white')), [])

    def test_printed_numbers_and_letters_are_not_contact_chips(self):
        for text in ('479', 'tin', 'P.', '9/2024'):
            pixels = np.full((340, 500, 3), (225, 223, 210), np.uint8)
            cv2.putText(pixels, text, (180, 180), cv2.FONT_HERSHEY_SIMPLEX, .8, (20, 20, 20), 2)
            with self.subTest(text=text):
                self.assertEqual(contact_chips(Image.fromarray(pixels)), [])

    def test_contactless_waves_in_both_polarities_and_sideways(self):
        for background, ink in (('white', 'black'), ('#174494', 'white')):
            image = Image.new('RGB', (400, 300), background)
            draw = ImageDraw.Draw(image)
            for radius in (12, 21, 30, 39):
                draw.arc((170-radius, 150-radius, 170+radius, 150+radius), -60, 60, fill=ink, width=3)
            self.assertTrue(contains(contactless_marks(image), (195, 150)))
            self.assertTrue(contains(contactless_marks(image), (209, 150)))
            self.assertTrue(contains(contactless_marks(image.transpose(Image.Transpose.ROTATE_90)), (150, 204)))

    def test_uniform_images_have_no_contactless_mark(self):
        for color in ('white', 'black', '#174494'):
            self.assertEqual(contactless_marks(Image.new('RGB', (400, 300), color)), [])


if __name__ == '__main__':
    unittest.main()
