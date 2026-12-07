# HF Antenna Gain Visualiser

**[www.gain.observer](https://www.gain.observer/)**

A 3D visualiser for HF antenna radiation patterns, powered by
NEC-2 compiled to WebAssembly.

Pick an antenna, set its frequency, height and ground, and see the radiation
pattern NEC-2 predicts for it: in 3D, as elevation and azimuth cuts, and as SWR
across the band. Comparison mode puts two configurations side by side. The
engine runs entirely in your browser, so nothing is uploaded and there is
nothing to install.

## Using it

Open [www.gain.observer](https://www.gain.observer/). It runs on phones,
tablets and desktops, and works offline once loaded.

Keyboard shortcuts:

- `t`: dark/light theme
- `u`: metric/imperial units
- `m`: normal/comparison mode

## What it models

Dipoles, inverted-V, sloping-V, inverted-L, vertical whips, folded dipoles,
delta loops (apex or corner fed), terminated deltas and 3-element wire Yagis,
from 1.8 to 30 MHz, over free space, perfect ground or real soil. The Yagi
shows a build sheet with every cut length and spacing.

The feed system is part of the model: coax or ladder line with its loss, a
common-mode choke, an impedance transformer, or a mast-base ATU feeding a
separate coax run. Gain figures are realized gain after those losses and any
mismatch. `docs/antenna-spec.md` describes the geometry and physics in detail.

Results depend on thin-wire segmentation, a flat homogeneous ground model,
and the feed system you specify.

The propagation view traces the antenna's rays through the International
Reference Ionosphere's monthly median above your location, using NOAA solar
activity, and shows where they land at your frequency or whether they pass
straight through. The map is shaded by median received signal level in
S-units for your transmitter power, after D-layer absorption and ground
reflection losses. Noise is not yet modelled, so it shows signal strength,
not whether a contact will work.

## About the project

This is a hosted application first. The source is open under GPL v3 and you are
welcome to read, fork or run it, but it is built and maintained to be used at
the link above rather than self-hosted, and the documentation is written with
that reader in mind.

It is GPL v3 because it statically links `nec2c` (by N. Kyriazis), which is
itself GPL v3. See LICENSE for the full text. The ionosphere model is a port of
PyIRI (MIT) using the IRI coefficient maps; see THIRD_PARTY_NOTICES.md.

## Privacy

There are no accounts and no cookies, and your antenna designs stay in your
browser. The site uses Cloudflare Web Analytics, which is cookie-free and
reports only totals (page views, browser type, country and page load times),
without identifying or fingerprinting you. The propagation view asks for your
location only when you request it, and the solar data comes straight from NOAA.
