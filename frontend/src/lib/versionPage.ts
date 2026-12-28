const REPOSITORY = 'https://github.com/mperezfo/Gamelog'

const RELEASE = /^v\d+\.\d+\.\d+$/
const COMMIT = /^[0-9a-f]{7,40}$/

export interface VersionPage {
  href: string
  tooltip: string
  /** The link's name for a screen reader, which says the version too. */
  name: string
}

/** The page on GitHub about a version of Gamelog: the notes of a release,
 * or the commit an edge build was made from. A local build ("dev") has
 * none. */
export function versionPage(version: string): VersionPage | null {
  if (RELEASE.test(version)) {
    return {
      href: `${REPOSITORY}/releases/tag/${version}`,
      tooltip: 'Release notes',
      name: `Release notes for ${version}`,
    }
  }
  if (COMMIT.test(version)) {
    return { href: `${REPOSITORY}/commit/${version}`, tooltip: 'Commit on GitHub', name: `Commit ${version} on GitHub` }
  }
  return null
}
