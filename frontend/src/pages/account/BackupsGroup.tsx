import { Section } from '../../components/Section'
import { ExportBackup, RestoreBackup, ScheduledBackupsSection } from './Backup'

/** The account's backups: the scheduled ones, and one to export or restore
 * by hand. */
export function BackupsGroup() {
  return (
    <>
      <ScheduledBackupsSection />
      <Section
        title="Download"
        description="The whole account in one .zip file, with every cover and picture."
      >
        <ExportBackup />
      </Section>
      <Section
        title="Restore"
        description="Replaces everything in this account with a Gamelog backup."
      >
        <RestoreBackup />
      </Section>
    </>
  )
}
