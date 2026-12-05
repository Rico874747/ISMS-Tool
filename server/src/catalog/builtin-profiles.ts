// Mitgelieferte Importprofile fuer bekannte Kundenvorlagen. Enthalten nur Spaltenzuordnungen, keine Normtexte.
// signature: normalisierte Spaltenkoepfe und Merkmale (#sheet, #codes, #text), siehe fingerprint() in mapping.ts.
import type { Mapping } from './mapping.js';

export interface BuiltinProfile { name: string; description: string; signature: string[]; mapping: Mapping }

export const BUILTIN_PROFILES: BuiltinProfile[] = [
  {
    "name": "Kundenvorlage Kapitel / Unterkapitel / Einträge (z.B. ISO/IEC 27001:2022)",
    "description": "Blätter Kapitel, Unterkapitel, Einträge; Text D = Kurzfassung, Kurztext D = Beschreibung",
    "signature": [
      "aktion",
      "katalog",
      "kapitelnr.",
      "u'kapnr.",
      "msnnr.",
      "text d",
      "kurztext d",
      "hilfetext d",
      "text e",
      "kurztext e",
      "hilfetext e",
      "bezug zu t/m",
      "a",
      "d",
      "g",
      "i",
      "s",
      "v",
      "k",
      "wiederbeschaffungsdauer",
      "key control",
      "prio",
      "muss",
      "gewicht",
      "r1",
      "r2",
      "r3",
      "r4",
      "r5",
      "r6",
      "r7",
      "r8",
      "r9",
      "r10",
      "r11",
      "r12",
      "r13",
      "r14",
      "r15",
      "r16",
      "r17",
      "r18",
      "#sheet:einträge",
      "#codes:plain",
      "#text:plain"
    ],
    "mapping": {
      "sheet": "Einträge",
      "headerRow": 5,
      "dataStartRow": 7,
      "language": "de",
      "code": {
        "columns": [
          3,
          4,
          5
        ],
        "dropTrailingZero": true,
        "dashPart": "whole"
      },
      "actionColumn": 1,
      "fields": {
        "title": {
          "column": 6,
          "mode": "first_line"
        },
        "summary": {
          "column": 6,
          "mode": "without_first_line"
        },
        "description": {
          "column": 7,
          "mode": "without_first_line"
        }
      },
      "titleFromStructure": true,
      "stripRepeatedTitles": true,
      "attributesColumn": 8,
      "roleColumns": [
        25,
        26,
        27,
        28,
        29,
        30,
        31,
        32,
        33,
        34,
        35,
        36,
        37,
        38,
        39,
        40,
        41,
        42
      ],
      "roleNameRow": 6,
      "flags": {
        "keyControl": 21,
        "priority": 22,
        "mandatory": 23,
        "weight": 24
      },
      "extraColumns": [],
      "structure": [
        {
          "sheet": "Kapitel",
          "headerRow": 1,
          "codeColumns": [
            3
          ],
          "titleColumn": 4,
          "actionColumn": 1
        },
        {
          "sheet": "Unterkapitel",
          "headerRow": 1,
          "codeColumns": [
            3,
            4
          ],
          "titleColumn": 5,
          "actionColumn": 1
        }
      ]
    }
  },
  {
    "name": "IKT-Minimalstandard 2023 (BWL)",
    "description": "Blätter Kapitel, Unterkapitel, Massnahmen; Nummern ID.AM-1; Text D = Kurzfassung, Titel aus dem ersten Satz",
    "signature": [
      "aktion",
      "katalog",
      "kapitelnr.",
      "u'kapnr.",
      "msnnr.",
      "text d",
      "kurztext d",
      "hilfetext d",
      "text e",
      "kurztext e",
      "hilfetext e",
      "bezug zu t/m",
      "w",
      "s",
      "v",
      "i",
      "k",
      "d",
      "a",
      "g",
      "key control",
      "prio",
      "muss",
      "gewicht",
      "#sheet:massnahmen",
      "#codes:dash",
      "#text:plain"
    ],
    "mapping": {
      "sheet": "Massnahmen",
      "headerRow": 5,
      "dataStartRow": 7,
      "language": "de",
      "code": {
        "columns": [
          3,
          4,
          5
        ],
        "dropTrailingZero": true,
        "dashPart": "after",
        "lastSeparator": "-"
      },
      "actionColumn": 1,
      "fields": {
        "summary": {
          "column": 6,
          "mode": "whole"
        },
        "description": {
          "column": 7,
          "mode": "whole"
        }
      },
      "titleFromStructure": true,
      "stripRepeatedTitles": true,
      "attributesColumn": 8,
      "roleColumns": [],
      "roleNameRow": null,
      "flags": {
        "keyControl": 21,
        "priority": 22,
        "mandatory": 23,
        "weight": 24
      },
      "extraColumns": [],
      "structure": [
        {
          "sheet": "Kapitel",
          "headerRow": 1,
          "codeColumns": [
            3
          ],
          "titleColumn": 4,
          "actionColumn": 1
        },
        {
          "sheet": "Unterkapitel",
          "headerRow": 1,
          "codeColumns": [
            3,
            4
          ],
          "titleColumn": 5,
          "actionColumn": 1
        }
      ]
    }
  }
];
