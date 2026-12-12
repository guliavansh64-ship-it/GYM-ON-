import test from 'node:test'
import assert from 'node:assert/strict'
import { problems } from './release-assets-check.mjs'

const sum = n => String(n).repeat(64)
const apkAsset = (name, digest) => ({ name, size: 2_000_000, digest: `sha256:${digest}`, state: 'uploaded' })
const asset = name => ({ name })

function releaseWithApks(names) {
  const texts = {}
  const assets = names.map((name, i) => {
    const digest = sum(i + 1)
    texts[`${name}.sha256`] = `${digest}  ${name}\n`
    return apkAsset(name, digest)
  })
  texts.SHA256SUMS = assets.map(a => {
    const digest = texts[`${a.name}.sha256`].split(' ')[0]
    return `${digest}  ${a.name}`
  }).join('\n') + '\n'
  assets.push(asset('SHA256SUMS'))
  return { assets, texts }
}

test('a GymOn release accepts the intentional rename from legacy OpenGym APKs', () => {
  const newApks = [
    'GymOn-1.4.6.apk',
    'GymOn-Plus-1.4.6.apk',
    'GymOn-HD-1.4.6.apk',
    'GymOn-WearOS-watch-only-1.4.6.apk',
  ]
  const { assets, texts } = releaseWithApks(newApks)
  // The Wear bundle is not an updater APK, but the release checker must recognize its renamed
  // asset as well when an earlier release included it.
  assets.push(asset('GymOn-Wear-1.4.6.aab'), asset('GymOn-Wear-1.4.6.sha256'))
  const previous = {
    tag_name: 'v1.4.5',
    assets: [
      ...[
        'openGym-1.4.5.apk', 'openGym-Plus-1.4.5.apk', 'openGym-HD-1.4.5.apk',
        'openGym-Wear-1.4.5.apk',
      ].flatMap(name => [asset(name), asset(`${name}.sha256`)]),
      asset('openGym-Wear-1.4.5.aab'),
      asset('openGym-Wear-1.4.5.sha256'),
      asset('SHA256SUMS'),
    ],
  }

  assert.deepEqual(problems({ tag_name: 'v1.4.6', assets }, texts, previous), [])
})

test('the migration exception does not hide a genuinely missing legacy asset', () => {
  const { assets, texts } = releaseWithApks([
    'GymOn-1.4.6.apk', 'GymOn-Plus-1.4.6.apk', 'GymOn-HD-1.4.6.apk',
  ])
  const previous = { tag_name: 'v1.4.5', assets: [asset('openGym-Wear-1.4.5.apk')] }
  assert.ok(problems({ tag_name: 'v1.4.6', assets }, texts, previous)
    .some(p => p.includes('GymOn-WearOS-watch-only-1.4.6.apk is missing')))
})
