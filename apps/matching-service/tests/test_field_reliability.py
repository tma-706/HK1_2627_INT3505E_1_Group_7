import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from matching_service.profiles import build_profiles
from matching_service.scoring import compare, rank
from matching_service.api import PostInput, RankInput, ranking
from pydantic import ValidationError

NAME = 'Nguy\u1ec5n V\u0103n A'
TEXT = f'H\u1ecd t\u00ean: {NAME}\nNg\u00e0y sinh: 01/02/2001\nC\u01a1 quan c\u1ea5p: H\u00e0 N\u1ed9i'

def profile(fields, uncertain_fields=None, **extra):
    p = {'fields': fields, **extra}
    if uncertain_fields is not None:
        p['uncertainFields'] = uncertain_fields
    return p

def ocr(text=TEXT, latin=None, **extra):
    return build_profiles('document_other', documents=[{
        'id': 'card-1', 'full_text': text, 'latin_full_text': latin if latin is not None else text,
        **extra,
    }])[0]

class FieldUncertainty(unittest.TestCase):
    def test_unrelated_issuer_does_not_penalize_name(self):
        result = compare(profile({'holderName': NAME}, []),
                         profile({'holderName': NAME, 'issuer': 'Ha Noi'}, ['issuer'], uncertain=True, inputConflicts=['issuer']))
        self.assertEqual((result['score'], result['evidenceLevel']), (100, 'weak'))

    def test_compared_uncertain_name_keeps_penalty(self):
        result = compare(profile({'holderName': NAME}, []), profile({'holderName': NAME}, ['holderName'], uncertain=True))
        self.assertEqual((result['score'], result['evidenceLevel']), (85, 'weak'))

    def test_legacy_global_flag_caps_evidence_without_inventing_field_scope(self):
        result = compare(profile({'holderName': NAME}, []), profile({'holderName': NAME, 'issuer': 'Ha Noi'}, uncertain=True, inputConflicts=['issuer']))
        self.assertEqual((result['score'], result['evidenceLevel']), (100, 'weak'))

    def test_certain_wrong_dob_rejected_despite_uncertain_issuer(self):
        self.assertIsNone(compare(profile({'holderName': NAME, 'dateOfBirth': '2001-02-01'}, []),
                                  profile({'holderName': NAME, 'dateOfBirth': '2002-02-01', 'issuer': 'Ha Noi'}, ['issuer'], uncertain=True)))

    def test_certain_wrong_id_rejected_despite_uncertain_issuer(self):
        self.assertIsNone(compare(profile({'holderName': NAME, 'documentNumber': '12345678'}, []),
                                  profile({'holderName': NAME, 'documentNumber': '12345679', 'issuer': 'Ha Noi'}, ['issuer'], uncertain=True)))

    def test_certain_wrong_name_rejected(self):
        self.assertIsNone(compare(profile({'holderName': NAME}, []), profile({'holderName': 'Tran Thi Binh'}, [])))

    def test_near_but_different_names_never_strong(self):
        result = compare(profile({'holderName': NAME}, []), profile({'holderName': 'Nguyen Van B'}, []))
        self.assertTrue(result is None or result['evidenceLevel'] == 'weak')

    def test_uncertain_id_cannot_be_sole_identity_anchor(self):
        self.assertIsNone(compare(profile({'documentNumber': '12345678'}, []),
                                  profile({'documentNumber': '12345678'}, ['documentNumber'])))

    def test_certain_id_is_still_strong_with_unrelated_uncertainty(self):
        result = compare(profile({'documentNumber': '12345678'}, []),
                         profile({'documentNumber': '12345678', 'issuer': 'Ha Noi'}, ['issuer'], uncertain=True))
        self.assertEqual((result['score'], result['evidenceLevel']), (100, 'strong'))

    def test_name_and_reliable_birthyear_are_moderate(self):
        result = compare(profile({'holderName': NAME, 'birthYear': '2001'}, []),
                         profile({'holderName': NAME, 'birthYear': '2001', 'issuer': 'Ha Noi'}, ['issuer'], uncertain=True))
        self.assertEqual((result['score'], result['evidenceLevel']), (100, 'moderate'))

    def test_uncertain_dob_also_taints_derived_birthyear(self):
        result = compare(profile({'holderName': NAME, 'birthYear': '2001'}, []),
                         profile({'holderName': NAME, 'dateOfBirth': '2001-02-01', 'birthYear': '2001'}, ['dateOfBirth']))
        self.assertEqual((result['score'], result['evidenceLevel']), (85, 'weak'))

    def test_input_conflict_cannot_be_cleared_by_empty_scope(self):
        result = compare(profile({'holderName': NAME}, []),
                         profile({'holderName': NAME}, [], inputConflicts=['holderName']))
        self.assertEqual(result['score'], 85)

    def test_two_ocr_variants_conflict_only_on_issuer(self):
        p = ocr(latin=TEXT.replace('H\u00e0 N\u1ed9i', 'Ha Nam'), uncertain=False, uncertain_texts=[])
        self.assertEqual(p['uncertainFields'], ['issuer'])
        self.assertEqual(compare(profile({'holderName': NAME}, []), p)['score'], 100)

    def test_low_quality_issuer_row_does_not_taint_name(self):
        p = ocr(uncertain=True, uncertain_texts=['C\u01a1 quan c\u1ea5p: H\u00e0 N\u1ed9i'])
        self.assertEqual(p['uncertainFields'], ['issuer'])
        self.assertEqual(compare(profile({'holderName': NAME}, []), p)['score'], 100)

    def test_low_quality_name_row_keeps_name_uncertain(self):
        p = ocr(uncertain=True, uncertain_texts=['H\u1ecd t\u00ean: ' + NAME])
        self.assertIn('holderName', p['uncertainFields'])
        self.assertEqual(compare(profile({'holderName': NAME}, []), p)['score'], 85)

    def test_low_quality_header_does_not_taint_fields(self):
        p = ocr(text='DOCUMENT HEADER\n' + TEXT, uncertain=True, uncertain_texts=['DOCUMENT HEADER'])
        self.assertEqual(p['uncertainFields'], [])

    def test_old_ocr_without_scope_records_unknown_not_all_fields(self):
        p = ocr(uncertain=True)
        self.assertEqual(p['uncertainFields'], [])
        self.assertTrue(p['uncertaintyUnknown'])

    def test_empty_scope_with_unlocated_warning_is_conservative(self):
        p = ocr(uncertain=True, uncertain_texts=[])
        self.assertEqual(p['uncertainFields'], [])
        self.assertTrue(p['uncertaintyUnknown'])

    def test_malformed_scope_is_conservative(self):
        p = ocr(uncertain=True, uncertain_texts=[None])
        self.assertEqual(p['uncertainFields'], [])
        self.assertTrue(p['uncertaintyUnknown'])

    def test_scope_cannot_rescue_ambiguous_card_identity(self):
        text = TEXT + '\nH\u1ecd t\u00ean: Tran Thi Binh'
        self.assertEqual(build_profiles('document_other', documents=[{'id': 'ambiguous', 'full_text': text,
                         'uncertain_texts': []}]), [])


    def test_legacy_conflicts_are_field_scoped_for_both_unrelated_fields(self):
        for key in ['issuer', 'academicYear']:
            with self.subTest(field=key):
                found = profile({'holderName': NAME, key: 'example'}, uncertain=True, inputConflicts=[key])
                result = compare(profile({'holderName': NAME}, []), found)
                self.assertEqual((result['score'], result['evidenceLevel']), (100, 'weak'))

    def test_legacy_unknown_quality_never_excuses_unrelated_birthyear_conflict(self):
        for key in ['issuer', 'academicYear']:
            with self.subTest(field=key):
                self.assertIsNone(compare(profile({'holderName': NAME, 'birthYear': '2001'}, []),
                    profile({'holderName': NAME, 'birthYear': '2002'}, uncertain=True, inputConflicts=[key])))

    def test_conflict_on_uncertain_birthyear_keeps_only_weak_candidate(self):
        result = compare(profile({'holderName': NAME, 'birthYear': '2001'}, []),
            profile({'holderName': NAME, 'birthYear': '2002'}, ['birthYear']))
        self.assertIsNotNone(result)
        self.assertEqual(result['evidenceLevel'], 'weak')
        self.assertLess(result['score'], 100)

    def test_legacy_unknown_id_is_not_a_sole_strong_anchor(self):
        self.assertIsNone(compare(profile({'documentNumber': '12345678'}, []),
            profile({'documentNumber': '12345678'}, uncertain=True)))

    def test_explicit_uncertain_id_and_correct_name_cannot_be_strong(self):
        result = compare(profile({'holderName': NAME, 'documentNumber': '12345678'}, []),
            profile({'holderName': NAME, 'documentNumber': '12345678'}, ['documentNumber']))
        self.assertEqual(result['evidenceLevel'], 'weak')

    def test_multiple_cards_cannot_be_combined_into_one_identity(self):
        cards = [{'id': 'a', 'full_text': TEXT, 'uncertain_texts': []},
                 {'id': 'b', 'full_text': TEXT.replace(NAME, 'Tran Thi Binh').replace('2001', '2002'), 'uncertain_texts': []}]
        found = build_profiles('document_other', description='Found two cards', documents=cards)
        self.assertEqual(len(found), 2)
        query = {'postId': 'lost-test', 'type': 'lost', 'categoryId': 'document_other',
                 'profiles': [profile({'holderName': NAME, 'birthYear': '2002'}, [])]}
        candidates = [{'postId': 'found-test', 'type': 'found', 'categoryId': 'document_other', 'profiles': found}]
        self.assertEqual(rank(query, candidates), [])

    def test_legacy_profile_is_accepted_through_api_model_and_rank(self):
        old = profile({'holderName': NAME, 'issuer': 'Example'}, uncertain=True, inputConflicts=['issuer'])
        request = RankInput(query={'postId': 'lost-test', 'type': 'lost', 'categoryId': 'document_other',
            'profiles': [profile({'holderName': NAME}, [])]}, candidates=[{'postId': 'found-test', 'type': 'found',
            'categoryId': 'document_other', 'profiles': [old]}])
        result = ranking(request)['items'][0]
        self.assertEqual((result['score'], result['evidenceLevel']), (100, 'weak'))

    def test_api_rejects_invalid_reliability_types_and_unknown_fields(self):
        for extra in [{'uncertaintyUnknown': 'false'}, {'uncertainFields': ['secret']}, {'uncertainFields': 'issuer'}]:
            with self.subTest(extra=extra), self.assertRaises(ValidationError):
                PostInput(postId='fake', type='lost', categoryId='document_other', profiles=[{'fields': {'holderName': NAME}, **extra}])


    def test_legacy_id_conflict_is_not_excused_by_issuer_warning(self):
        for unrelated in ['issuer', 'academicYear']:
            with self.subTest(field=unrelated):
                self.assertIsNone(compare(profile({'holderName': NAME, 'documentNumber': '12345678'}, []),
                    profile({'holderName': NAME, 'documentNumber': '12345679'}, uncertain=True, inputConflicts=[unrelated])))

    def test_unknown_ocr_flag_never_becomes_uncertain_birthyear(self):
        for extra in [{'uncertain': True}, {'uncertainFields': [], 'uncertaintyUnknown': True}]:
            with self.subTest(extra=extra):
                self.assertIsNone(compare(profile({'holderName': NAME, 'birthYear': '2001'}, []),
                    profile({'holderName': NAME, 'birthYear': '2002'}, **extra)))

    def test_unknown_scope_caps_agreeing_name_and_birthyear(self):
        result=compare(profile({'holderName': NAME, 'birthYear': '2001'}, []),
            profile({'holderName': NAME, 'birthYear': '2001'}, [], uncertaintyUnknown=True))
        self.assertEqual((result['score'], result['evidenceLevel']), (100, 'weak'))


    def test_conflicting_uncertain_document_number_keeps_only_weak_candidate(self):
        result=compare(profile({'holderName': NAME, 'documentNumber': '12345678'}, []),
            profile({'holderName': NAME, 'documentNumber': '12345679'}, ['documentNumber']))
        self.assertIsNotNone(result)
        self.assertEqual(result['evidenceLevel'], 'weak')
        self.assertLess(result['score'], 100)

if __name__ == '__main__':
    unittest.main(verbosity=2)
