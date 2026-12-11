<?php

namespace App\Domains\LegacyImport\Console;

use App\Domains\LegacyImport\DatabaseLegacySource;
use App\Domains\LegacyImport\FileLegacySource;
use App\Domains\LegacyImport\LegacyImporter;
use Illuminate\Console\Command;

/**
 * hardlopen:import: copies the data of the previous app into this database. Safe to repeat.
 */
final class ImportLegacyCommand extends Command
{
    protected $signature = 'hardlopen:import
        {--file= : Snapshot-bestand (JSON van GET /api/sync van de oude app) in plaats van de legacy-database}
        {--dry-run : Alles uitvoeren en vergelijken, daarna terugdraaien}
        {--json : Alleen het resultaat als JSON op stdout (voor scripts/import-rapport.py)}';

    protected $description = 'Importeert de gegevens van de oude Hardlooptool (idempotent, met telling en vergelijking)';

    public function handle(LegacyImporter $importer): int
    {
        $file = $this->option('file');
        $dryRun = (bool) $this->option('dry-run');
        $source = is_string($file) && $file !== '' ? new FileLegacySource($file) : new DatabaseLegacySource;

        $result = $importer->run($source, $dryRun);

        if ($this->option('json')) {
            $this->line((string) json_encode(['dryRun' => $dryRun] + $result, JSON_UNESCAPED_UNICODE));

            return $result['ok'] ? self::SUCCESS : self::FAILURE;
        }

        $this->line($dryRun ? 'Droogloop: er is niets opgeslagen.' : 'Import uitgevoerd.');
        $rows = [];
        foreach ($result['collections'] as $name => $report) {
            $rows[] = [$name, $report['old'], $report['unique'], $report['new'], $report['cleaned'], $report['newer'], count($report['rejected']), count($report['mismatches'])];
        }
        $this->table(['Collectie', 'Oud', 'Uniek', 'Nieuw', 'Opgeschoond', 'Nieuwer in nieuw', 'Afgewezen', 'Verschillen'], $rows);
        $this->line(sprintf('Streams: oud %d, geïmporteerd %d, zonder activiteit %d', $result['streams']['old'], $result['streams']['imported'], $result['streams']['orphans']));

        $this->line(sprintf('Admin-tokens: oud %d, overgenomen %d', $result['adminTokens']['old'], $result['adminTokens']['imported']));

        foreach ($result['collections'] as $name => $report) {
            foreach (array_slice($report['rejected'], 0, 20) as $reject) {
                $this->warn("{$name} {$reject['id']} afgewezen: {$reject['reason']}");
            }
            foreach (array_slice($report['mismatches'], 0, 20) as $id) {
                $this->warn("{$name} {$id}: verschilt van de bron");
            }
        }

        if (! $result['ok']) {
            $this->error('Import niet schoon: los de meldingen op.');

            return self::FAILURE;
        }
        $this->info('Aantallen en records komen overeen.');

        return self::SUCCESS;
    }
}
