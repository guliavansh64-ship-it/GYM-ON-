// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import itPack from '../locales/it.js'
import { _setLangState } from '../lib/i18n-core.js'
import GymonLogoPicker from './GymonLogoPicker.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mounted = []
function renderPicker(S = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => { root.render(<GymonLogoPicker S={S} update={() => {}} />) })
  return host
}

afterEach(() => {
  act(() => {
    mounted.splice(0).forEach(({ root, host }) => {
      root.unmount()
      host.remove()
    })
  })
  _setLangState('en', {}, null, null)
})

describe('GymonLogoPicker localization', () => {
  it('translates picker copy, logo labels, and seasonal windows into Italian', () => {
    _setLangState('it', itPack, null, null)
    const host = renderPicker({ seasonal: { logoTheme: 'summer' } })

    expect(host.textContent).toContain(itPack['Logo switches automatically for each season and festival, or pick one below to preview.'])
    expect(host.textContent).toContain(itPack['Match accent color to active logo'])
    expect(host.textContent).toContain(itPack['Auto changes theme color with each season and festival.'])
    expect(host.textContent).toContain(itPack['Summer'])
    expect(host.textContent).toContain(itPack['Apr – Jun'])
    expect(host.querySelector('[role="radiogroup"]').getAttribute('aria-label')).toBe(itPack['GymOn seasonal logos'])
  })
})
