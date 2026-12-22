// "About jFit": who makes it, what it is built on, and the notices the licences ask to travel with
// the app (AGPL, and the MIT permission text). The legal text stays in English, as written.
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { Row, Section } from '../components/ui.jsx'
import { t } from '../lib/i18n.js'

const SOURCE = 'https://github.com/ismaelthesilva/jfit-platform'
const open = url => window.open(url, '_blank', 'noopener')

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`

export default function About() {
  const nav = useNavigate()
  return <div className="narrow">
    <div className="hdr">
      <button className="iconbtn" data-back="/settings/about" onClick={() => nav('/settings/about')} aria-label={t('Settings')}><Icon name="chevronLeft" /></button>
      <div style={{ flex: 1, marginInlineStart: 12 }}><h1>{t('About jFit')}</h1></div>
    </div>
    <div className="card about-lead">{t('jFit is developed by Base Logic Labs, based on openGym.')}</div>

    <Section>
      <Row icon="info" iconTint="var(--grey)" title={t('Version')} value={'v' + __APP_VERSION__} />
      <Row icon="share" iconTint="var(--blue)" title={t('Source code')} accessory="chevron" onClick={() => open(SOURCE)} />
    </Section>

    <div className="card about-legal" lang="en" dir="ltr">
      <h2>Licence</h2>
      <p>jFit is a modified version of openGym, Copyright © 2026 Duarte Santos. Modifications Copyright © 2026 Base Logic Labs.</p>
      <p>The code is free software under the GNU Affero General Public License, version 3. You may use, study, share and change it under that licence. It comes with no warranty. The full licence text is at <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noopener">gnu.org/licenses/agpl-3.0</a>.</p>

      <h2>Exercise images and brand</h2>
      <p>The exercise stills and animations, the jFit name, logos and artwork are © 2026 Base Logic Labs, all rights reserved. They are not covered by the AGPL.</p>

      <h2>Third-party software and data</h2>
      <ul>
        <li>MuscleMap, body diagrams. MIT, © 2026 Melih Colpan.</li>
        <li>ExerciseDB, part of the exercise text. MIT, © 2026 Hasan Emir Yıldırım.</li>
        <li>lean-qr, QR codes. MIT, © 2021-2025 David Evans.</li>
        <li>jsQR and capacitor-mlkit, code scanning. Apache License 2.0.</li>
      </ul>
      <h2>MIT License</h2>
      <p className="about-mit">{MIT}</p>
    </div>
  </div>
}
