[← Research index](../../README.md) · [Citations and research notes](../../CITATIONS.md)

# AlphaFold Kinome

Method audit · Report · CDL-006 v2.2

## Question

When the substrate is itself a kinase, how often does the ranking return that same kinase ahead of an annotated external one?

## Contribution

The audit covers six species, 548,045 phosphosites and 1,303 kinases. On the **362 high-confidence human sites** with an annotated external kinase in the specified benchmark, the substrate kinase ranked first in **64.09%** of cases. Scoring external candidates on a separate track raised their Top-1 recall from **19.06% to 41.44%**.

## Scope

These percentages describe a particular benchmark and evaluation rule. They do not establish experimental validation or clinical utility. The manuscript accompanies the v2.2 software archive.

## Use in subsequent work

### BrightBurrow Labs · Separate ranking tracks

[Calibrated AlphaFold Kinome Prioritization of 20 Never-Assayed Germline Mendelian Phosphosite-Abolishing Variants of Uncertain Significance Across 19 Non-Oncology Disease Genes](https://doi.org/10.5281/zenodo.25720115) (2026-12-28)

The accompanying report cites CDL-006 v2.2 for the self-assignment issue and uses the separate ranking of external kinases in its prioritization procedure.

[p. 4, method](https://zenodo.org/records/25720115/files/alphafold-kinome-phosphosite-vus-v1.0.0-paper.pdf#page=4) · [p. 10, Hsieh (2026)](https://zenodo.org/records/25720115/files/alphafold-kinome-phosphosite-vus-v1.0.0-paper.pdf#page=10)

### Recep Sirin · Kinase self-assignment

[Pre-Registered Structural, Single-Cell, Spatial, and Clinical-Safety Triage of the Human Ser/Thr Kinome in Vitiligo Using AlphaFold Kinome](https://github.com/recepsirin/vitiligo-initiative/blob/5a8265debe64c978cd2fe12511551607985b3c93/docs/kinome/kinome-preprint-draft.md) (The Vitiligo Initiative, Technical Note v1.1, December 2026)

Sirin credits the Sun16z audit in a post hoc check of whether AlphaFold Kinome could rank a substrate as its own kinase. None of the 38 proteins in the vitiligo panel appeared in the model’s list of 372 human kinases, so self-assignment was not possible in this panel.

[Attribution, line 49](https://github.com/recepsirin/vitiligo-initiative/blob/5a8265debe64c978cd2fe12511551607985b3c93/docs/kinome/kinome-preprint-draft.md?plain=1#L49) · [Check 4, line 65](https://github.com/recepsirin/vitiligo-initiative/blob/5a8265debe64c978cd2fe12511551607985b3c93/docs/kinome/kinome-preprint-draft.md?plain=1#L65) · [Results, line 97](https://github.com/recepsirin/vitiligo-initiative/blob/5a8265debe64c978cd2fe12511551607985b3c93/docs/kinome/kinome-preprint-draft.md?plain=1#L97) · [Audit report, lines 103–105](https://github.com/recepsirin/vitiligo-initiative/blob/5a8265debe64c978cd2fe12511551607985b3c93/docs/kinome/kinome-hardening-audit.md?plain=1#L103-L105)

## Evidence

[Report PDF](https://github.com/Sun16z/alphafold-kinome-audit/blob/main/manuscript/CDL006_AFK_Audit_bioRxiv_v2.2.pdf) · [Version 2.2](https://doi.org/10.5281/zenodo.25093361) · [Code and benchmark definitions](https://github.com/Sun16z/alphafold-kinome-audit) · [All releases](https://doi.org/10.5281/zenodo.25093360)

## Suggested citation

Chi Hsien Hsieh (2026). [Kinase self-assignment and context-dependent PDHK-family ranking in AlphaFold Kinome](https://doi.org/10.5281/zenodo.25093361). CDL-006, version 2.2, manuscript and research software.
