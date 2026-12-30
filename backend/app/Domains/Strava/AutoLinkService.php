<?php

namespace App\Domains\Strava;

use App\Domains\History\HistoryCollection;
use App\Domains\Integrations\IntegrationLog;
use App\Domains\Sync\ServerWriter;
use App\Domains\Sync\SyncService;
use App\Support\Sync\InvalidRecord;
use App\Support\Sync\RecordMeta;

/** After a Strava or Garmin sync: links new runs to the suggested training (history record `auto-<activity>`). */
final class AutoLinkService
{
    private const TIME_ZONE = 'Europe/Amsterdam';

    public function __construct(
        private readonly SyncService $sync,
        private readonly HistoryCollection $history,
        private readonly ServerWriter $writer,
        private readonly IntegrationLog $log,
    ) {}

    /** Returns the number of runs linked. */
    public function run(?int $now = null): int
    {
        $now ??= RecordMeta::nowMs();
        $snapshot = $this->sync->snapshot();
        $history = [];
        $existing = [];
        foreach (is_array($snapshot['history'] ?? null) ? $snapshot['history'] : [] as $h) {
            if (is_array($h) && is_string($h['id'] ?? null)) {
                $id = $h['id'];
                /** @var array<string, mixed> $h */
                $history[$id] = $h;
                $existing[$id] = true;
            }
        }
        $live = array_values(array_filter($history, static fn (array $h): bool => ($h['deleted'] ?? false) !== true));
        $replaced = [];
        foreach (AutoLinker::replaced($live) as $record) {
            $record = $this->history->clean($record);
            $history[is_string($record['id'] ?? null) ? $record['id'] : ''] = $record;
            $replaced[] = $record;
        }
        $this->writer->write($this->history, $replaced);
        $snapshot['history'] = array_values($history);
        $corrected = [];
        foreach (AutoLinker::corrected($snapshot, $now, self::TIME_ZONE) as $record) {
            $record = $this->history->clean($record);
            $history[is_string($record['id'] ?? null) ? $record['id'] : ''] = $record;
            $corrected[] = $record;
        }
        $this->writer->write($this->history, $corrected);
        $snapshot['history'] = array_values($history);
        $records = [];
        foreach (AutoLinker::plan($snapshot, $now, self::TIME_ZONE, $existing) as $record) {
            try {
                $records[] = $this->history->clean([...$record, 'updatedAt' => $now]);
            } catch (InvalidRecord $e) {
                $this->log->write('strava', 'warn', 'Automatisch koppelen overgeslagen: '.$e->getMessage());
            }
        }
        $this->writer->write($this->history, $records);
        if ($records !== []) {
            $this->log->write('strava', 'info', count($records).' loopje(s) automatisch aan een training gekoppeld.');
        }

        return count($records);
    }
}
