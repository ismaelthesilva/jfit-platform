# Third-party notices

JFit is a modified version of openGym (https://github.com/DuarteSantos8/openGym), renamed in
2026. The notices below are the original ones and still apply.

openGym — Copyright (C) 2026 Duarte Santos.
openGym's own code is licensed under the **GNU AGPL v3.0** (see [LICENSE](LICENSE)).

## App store exception

As an additional permission under section 7 of the AGPL v3.0, the copyright holder permits
distribution of the openGym mobile application through app store platforms (such as the
Apple App Store and Google Play) whose terms of service would otherwise be incompatible
with the AGPL, provided the corresponding source code remains available under the AGPL at
the project repository. This permission applies to the distribution channel only and does
not otherwise limit the license.

## Body diagram geometry

The muscle outlines the body maps are drawn from (`frontend/src/lib/body-paths.js`) are derived
from [**MuscleMap**](https://github.com/melihcolpan/MuscleMap) by Melih Colpan, used under the
**MIT License** and reproduced below. MuscleMap ships its path data as Swift source rather than
`.svg` files; the paths were converted to a JSON module, its sub-group shapes were dropped, and
nothing else about the artwork was changed.

```
MIT License

Copyright (c) 2026 Melih Colpan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Exercise media (stills and animations)

The exercise stills and animations in `catalogue/media/` are original JFit media produced by Base
Logic Labs. Copyright © 2026 Base Logic Labs (Ismael Silva), **all rights reserved**. **They are not
covered by JFit's or openGym's AGPL.** The terms are in
[catalogue/media/LICENSE.md](catalogue/media/LICENSE.md): no copying, redistribution, hotlinking,
extraction, derivative works, AI use or use in other products without a written licence, which can
be requested at me@ismaelsilva.com.

The exercise media that shipped with openGym (licensed to openGym by Gym visual,
gymvisual.com) are **not** part of JFit and are not included in this repository.

## JFit brand and artwork

The JFit name, the JF monogram and the JFit / Jackie Fitness logos, the app icons, splash
screens, screenshots, banner and social images and the other artwork created for JFit are
© 2026 Base Logic Labs (Ismael Silva), **all rights reserved**. **They are not covered by the
AGPL**, and no right to use the name or logo as a trademark is granted (AGPL v3.0, section 7).
Forks must remove or replace them. The full terms and the list of files are in
[BRANDING.md](BRANDING.md).

## Exercise text (names, muscles, descriptions, instructions)

The catalogue in `catalogue/` is openGym's own and is edited by its community (see
`catalogue/README.md`). Entries marked `"textSource": "exercisedb"` (the 1,324 exercises openGym
shipped before v1.4.0) keep names, muscles and instructions that originate from
[**ExerciseDB v1**](https://exercisedb.dev/) by AscendAPI and reached openGym through
[**hasaneyldrm/exercises-dataset**](https://github.com/hasaneyldrm/exercises-dataset), under the MIT
licence reproduced below. Everything else in the catalogue (the newer exercises, every description,
the muscle-map corrections and all translations) was written for openGym and is covered by
openGym's AGPL.

```
MIT License

Copyright (c) 2026 Hasan Emir Yıldırım

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation and data files (the "Software"),
to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or
sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Brazilian Portuguese exercise instructions and names (now in `catalogue/i18n/pt-BR.json`) are original translations of that
English source produced with OpenAI Codex and Anthropic Claude Code
language-model assistance. They are not copied from a separate Portuguese
dataset. Their review status and translation policy are documented alongside
the source files.

## Gym check-in QR codes and barcodes

The gym check-in feature (a saved membership code shown as a QR code or barcode on the phone,
added by importing a photo or scanning with the camera) uses three third-party packages. All are
permissively licensed and compatible with openGym's AGPL, and all load on demand: the QR renderer
and the browser decoder only when a card is shown or scanned, the ML Kit plugin only in the
Android/iOS app. Barcodes (Code 128, Code 39, EAN-13, EAN-8, UPC-A) are drawn, and read in
browsers without a native `BarcodeDetector`, by openGym's own code (`frontend/src/lib/barcode.js`),
under openGym's license.

### QR rendering — `lean-qr`

openGym renders each saved code on the phone with [**lean-qr**](https://github.com/davidje13/lean-qr)
by David Evans, used under the **MIT License** and reproduced below. Only the code's stored value
is kept; the picture is generated fresh from that value each time it is shown, never stored.
It runs the same way in the app and in the browser/PWA.

```
MIT License

Copyright (c) 2021-2025 David Evans

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Camera scan & photo decode in the browser — `jsQR`

In a browser (including the installed PWA), reading a code from the camera or from an imported
photo uses [**jsQR**](https://github.com/cozmo/jsQR) by Cosmo Wolfe, under the **Apache License
2.0** (text at <https://www.apache.org/licenses/LICENSE-2.0> and in the package's own `LICENSE`).
Where the browser has a native `BarcodeDetector`, that is tried first and jsQR is the fallback
(with openGym's own reader for barcodes).
Video frames are decoded in memory and never uploaded or stored.

### Camera scan & photo decode in the app — `@capacitor-mlkit/barcode-scanning`

In the Android/iOS app, reading a code — from the camera or from an imported photo — uses the
[**@capacitor-mlkit/barcode-scanning**](https://github.com/capawesome-team/capacitor-mlkit) plugin
by the Capawesome Team (Robin Genz), a Capacitor wrapper around Google's ML Kit, used under the
**Apache License 2.0**. openGym pins the `7.x` line to stay on Capacitor 7. The full license text is
available at <https://www.apache.org/licenses/LICENSE-2.0> and in the package's own `LICENSE` file.
The decoded string is what openGym keeps; the photo itself is never stored.

## Garmin watches: the Connect IQ Mobile SDK

The phone's link to the openGym Garmin watch app (docs/GARMIN.md) uses Garmin's **Connect IQ
Mobile SDK**: on Android `com.garmin.connectiq:ciq-companion-app-sdk` (Maven Central), on the
iPhone the `ConnectIQ.xcframework` Swift package from
<https://github.com/garmin/connectiq-companion-app-sdk-ios>. It is **not open source**: Garmin
licenses it under the *Garmin Connect IQ SDK License Agreement* and the *Connect IQ Application
Developer Agreement* (<https://developer.garmin.com/connect-iq/sdk/>). openGym's repository does not
contain it; the build fetches it.

It is only in the builds that already carry other closed platform code: the GitHub APK and the
Google Play build (beside Google Play services' Wearable Data Layer) and the App Store build. The
F-Droid build leaves it out (`app/build.gradle`, checked by `scripts/android/check-fdroid.sh`), and
there the Garmin page says the link is not in that build. openGym's own Garmin code
(`frontend/garmin`, `GarminLink`, `GarminMessages`) stays AGPL.

As an additional permission under section 7 of the AGPL v3.0, the copyright holder permits
conveying the openGym mobile application, and works based on it, combined or linked with the
Garmin Connect IQ Mobile SDK and with closed platform libraries the operating system or its app
store requires for a feature (such as Google Play services' Wearable Data Layer or Apple's
system frameworks), without the Corresponding Source of those libraries. Everything else stays
under the AGPL: openGym's own source, including the code that talks to these libraries, must
remain available as the license requires.

## Exercise photos from free-exercise-db (JFit additions)

JFit's own exercise stills and clips (the A→B→A clips and A-frame stills that JFit generates
itself, kept out of this repository) are derived from photographs and exercise data of the
[**free-exercise-db**](https://github.com/yuhonas/free-exercise-db) project by yuhonas and
contributors, which declares its content as released under The Unlicense (public domain
dedication). These materials are **not** covered by JFit's or openGym's AGPL. Some of the
photographs carry third-party marks (for example a "BODYBUILDING.com" logo) and their original
rights holders are unknown, so JFit makes no representation about them and intends to replace
them with original or properly licensed material before any commercial distribution.
