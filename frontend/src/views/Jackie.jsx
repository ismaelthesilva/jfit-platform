// "Meet Jackie": who is behind the app, told as one page: hook, video, story, clients, about.
// Nothing is sold here (the store apps do not link to payments). The video loads only when tapped,
// and the client photos come from the site, so neither is part of this repository.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'
import { getLang } from '../lib/i18n-core.js'
import { useOfflineBuild } from '../lib/use-offline-build.js'
import { jackieContent, VIDEO_SRC, CONTACT } from '../lib/jackie-content.js'

const hide = e => { e.currentTarget.style.display = 'none' }

export default function Jackie() {
  const nav = useNavigate()
  const offline = useOfflineBuild()
  const [playing, setPlaying] = useState(false)
  const c = jackieContent(getLang())
  return <div className="narrow jk">
    <div className="hdr">
      <button className="iconbtn" data-back="/home" onClick={() => nav('/home')} aria-label={c.back}><Icon name="chevronLeft" /></button>
    </div>
    <div className="jk-eyebrow">{c.eyebrow}</div>
    <h1 className="jk-hook">{c.hook}</h1>
    <p className="jk-sub">{c.sub}</p>

    {!offline && <div className="jk-video">
      {playing
        ? <iframe src={VIDEO_SRC} title={c.play} allow="autoplay; fullscreen" allowFullScreen />
        : <button type="button" onClick={() => setPlaying(true)}><span aria-hidden="true">▶</span>{c.play}</button>}
    </div>}

    <div className="card">
      <h2>{c.storyTitle}</h2>
      {c.story.map(p => <p key={p}>{p}</p>)}
    </div>

    <h2 className="jk-h">{c.reviewsTitle}</h2>
    {c.reviews.map(r => <div className="card jk-review" key={r.name}>
      {!offline && <img src={r.img} alt="" loading="lazy" onError={hide} />}
      <div className="jk-stat">{r.stat}</div>
      <blockquote>“{r.quote}”</blockquote>
      <div className="muted small">{r.name}</div>
    </div>)}
    <div className="muted small jk-note">{c.disclaimer}</div>

    <div className="card">
      <h2>{c.aboutTitle}</h2>
      <p>{c.about}</p>
      <div className="jk-facts">
        {c.facts.map(([n, label]) => <div key={label}><b>{n}</b><span className="muted small">{label}</span></div>)}
      </div>
      <ul>{c.credentials.map(x => <li key={x}>{x}</li>)}</ul>
    </div>

    <h2 className="jk-h">{c.closeTitle}</h2>
    <p className="jk-sub">{c.close}</p>
    <Button variant="primary" onClick={() => window.open(CONTACT, '_blank', 'noopener')}>{c.cta}</Button>
  </div>
}
