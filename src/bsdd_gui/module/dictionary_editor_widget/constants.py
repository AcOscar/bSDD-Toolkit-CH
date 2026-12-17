from __future__ import annotations

from typing import get_args

from bsdd_json.type_hints import LANGUAGE_ISO_CODE

LANGUAGE_ISO_CODES = list(get_args(LANGUAGE_ISO_CODE))

DICTIONARY_PRESETS = {
    "OrganizationCode": None,
    "DictionaryCode": None,
    "DictionaryName": None,
    "DictionaryVersion": None,
    "LanguageIsoCode": LANGUAGE_ISO_CODES,
    "LanguageOnly": None,
    "UseOwnUri": None,
    "DictionaryUri": None,
    "License": None,
    "LicenseUrl": None,
    "ChangeRequestEmailAddress": None,
    "ModelVersion": ["1.0", "2.0"],
    "MoreInfoUrl": None,
    "QualityAssuranceProcedure": None,
    "QualityAssuranceProcedureUrl": None,
    "ReleaseDate": None,
    "Status": ["Preview", "Active", "Inactive"],
}
