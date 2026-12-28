[← Research index](../../README.md) · [Citations and research notes](../../CITATIONS.md)

# Unique multiset sums

Preprint · Lean 4 · 7 December 2026

## Question

How small can a cyclic group be if the sum of n distinct elements identifies the original multiset among all n-term multisets of those elements?

## Contribution

I proved **Nₘᵢₙ(7) = 124** and the cyclic lower bound **N ≥ (23/16) · 2ⁿ⁻¹** for n ≥ 3. The paper also gives a group-order bound outside the elementary abelian equality case.

## Scope

The exact value here concerns seven elements. Robert Renneson later presented a proof for the full cyclic conjecture. The links below separate his result from my lower bound, computation and reduction arguments.

## Use in subsequent work

### Robert Renneson · Projection argument

[Fonollosa’s minimum-modulus conjecture for unique multiset sums](https://hexagonmath.org/2612.01482v1) (2026-12-12)

Section 1.2 records the lower bound and the seven-element value. It singles out antipodal-pair projection as one of three prior ideas entering the proof.

[p. 3, §1.2](https://hexagonmath.org/pdf/2612.01482v1#page=3) · [p. 41, [5]](https://hexagonmath.org/pdf/2612.01482v1#page=41)

### Aydin Heugh · Quotient step

[Fonollosa’s minimum-modulus conjecture holds for n = 10](https://doi.org/10.5281/zenodo.24876452) (2026-12-05)

Lemma 2.5 credits the quotient step to the min-modulus-gap project, alongside Sitjar’s related lemma. The paper also cites the earlier pull request.

[p. 4, Lemma 2.5](https://zenodo.org/records/24876452/files/The_least_modulus_of_a_valid_ten_element_set_is_1016.pdf#page=4) · [p. 20, [12–13]](https://zenodo.org/records/24876452/files/The_least_modulus_of_a_valid_ten_element_set_is_1016.pdf#page=20)

### Vadim Genkin · Excluding group orders

[Unique multiset sums in finite abelian groups: odd order, gluing, and the small cases](https://arxiv.org/abs/2612.19109) (2026-12-01)

For seven elements, the lower bound rules out group orders 65 through 75. The two cited software versions appear under C. H. Hsieh and Sun16z.

[p. 7, §8](https://arxiv.org/pdf/2612.19109#page=7) · [p. 12, [6] and [12]](https://arxiv.org/pdf/2612.19109#page=12)

## Evidence

[Preprint PDF](https://zenodo.org/records/24926640/files/min_modulus_gap.pdf) · [Preprint DOI](https://doi.org/10.5281/zenodo.24926640) · [Lean 4 project](https://github.com/Sun16z/min-modulus-gap) · [All software versions](https://doi.org/10.5281/zenodo.24586140)

## Suggested citation

C. H. Hsieh (2026). [A 23/16 · 2^(n−1) Lower Bound and a Kernel-Checked Proof of N_min(7) = 124 for the Unique Multiset-Sum Problem](https://doi.org/10.5281/zenodo.24926640). Zenodo preprint. For a specific formal result, cite the [software release](https://doi.org/10.5281/zenodo.24586140) used.
