import { Section } from '../../components/Section'
import { ExportBackup, RestoreBackup, ScheduledBackupsSection } from './Backup'

/** The account's backups: the scheduled ones, and one to export or restore
 * by hand. */
export function BackupsGroup() {
  return (
    <>
      <ScheduledBackupsSection />
      <Section
        title="Export"
        description="The whole account as one file: games, lists, profile and password, with every cover and avatar."
      >
        <ExportBackup />
      </Section>
      <Section
        title="Restore"
        description="Replaces everything in this account with what a backup made here holds."
      >
        <RestoreBackup />
      </Section>
    </>
  )
}
