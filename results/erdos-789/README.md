[← Research index](../../README.md) · [Citations and research notes](../../CITATIONS.md)

# Erdős #789

Partial result · Lean 4 · Palomar v1

## Question

Given n distinct integers, how large a subset can one always choose so that equal subset sums have equal numbers of terms? Write h(n) for that guaranteed size.

## Contribution

I formalized Straus’s classical upper bound in Lean 4. The recorded theorem gives **h(n)² ≤ 6n** for every natural number n, hence h(n) = O(√n). The repository also identifies the separate port of Samuel Korsky’s lower bound.

## Scope

An upper bound alone leaves open whether a fixed positive multiple of √n can always be guaranteed. Elias subsequently disproved that possibility. The precise order of h(n) remains open in the linked records.

## How the results fit together

| December 2026 | Contribution | Scope |
| --- | --- | --- |
| 7 Dec · Justin Hsieh | [Straus upper bound](https://palomar-registry.org/entry.html?id=PALOMAR-2026-12-07-000024&version=1) | Formalization of h(n)² ≤ 6n. |
| 10 Dec · Formal Conjectures | [Merged PR #9357](https://github.com/google-deepmind/formal-conjectures/pull/9357) | Added a [link to the Palomar proof](https://github.com/google-deepmind/formal-conjectures/blob/6db7c07924877fb79795d24585973200f9213d6b/FormalConjectures/ErdosProblems/789.lean#L91-L95) for the upper-bound variant. |
| 11 Dec · Cinna Davis and OpenAI Codex | [Simultaneous congruences](https://github.com/1337isnot1337/solved-conjectures/blob/main/results/erdos-789-simultaneous-congruences/README.md) | Sufficient conditions and a limitation of a particular method. |
| 15 Dec · Elias | [Approved square-root variant](https://conjectures.io/problems/erdos789-erdos-789-variants-sq) | [The proof](https://conjectures.io/results/32552def-0230-4397-b8ad-a0ea6a0fa66c/solution) gives h(n) = o(√n). |

[Davis’s review](https://github.com/1337isnot1337/solved-conjectures/blob/main/results/erdos-789-simultaneous-congruences/REVIEW.md#L12) explicitly credits Sun16z with assigning a separate modulus to each group and with common-difference estimates. The [research notes](https://github.com/Sun16z/erdos789/blob/2d09c6587878a4595618c8ceb3a4b12f55c0850c/RESEARCH_NOTES.md#L130-L135) and the [common-step lemma](https://github.com/Sun16z/erdos789/blob/2d09c6587878a4595618c8ceb3a4b12f55c0850c/Erdos789/ChannelBarriers.lean#L234-L244) give the assumptions for these estimates.

## Evidence

[Problem statement](https://www.erdosproblems.com/789) · [Lean development](https://github.com/Sun16z/erdos789) · [UpperBound.lean](https://github.com/Sun16z/erdos789/blob/main/Erdos789/UpperBound.lean) · [Palomar registration](https://palomar-registry.org/entry.html?id=PALOMAR-2026-12-07-000024&version=1) · [Erdős Ledger](https://erdosledger.com/problems/789)

## Suggested citation

Justin Hsieh (2026). [Straus Upper Bound for Erdős Problem #789](https://palomar-registry.org/entry.html?id=PALOMAR-2026-12-07-000024&version=1). Palomar record PALOMAR-2026-12-07-000024, version 1. The classical bound is due to E. G. Straus.
