<?php

namespace App\Domains\History;

use App\Domains\Trainings\TrainingCleaner;
use App\Support\Sport;
use App\Support\Sync\InvalidRecord;
use App\Support\Sync\JsCompat;
use App\Support\Sync\RecordMeta;

/**
 * Validation of a run in the history, ported 1-to-1 from cleanHistory, cleanLog and cleanStepLog
 * in the previous implementation (store.js, stats.js).
 */
final class HistoryCleaner
{
    /** Values are stored in saved data: never rename them. */
    public const PAIN_AREAS = ['voet', 'enkel', 'achilles', 'kuit', 'scheen', 'knie', 'hamstring', 'bovenbeen', 'heup', 'rug', 'anders'];

    /** Duo training: whose phone logged it (see RunSports::isRun for 'steady'). Stored in saved data: never rename them. */
    public const DUO_ROLES = ['fast', 'steady'];

    public const NOTE_LENGTH = 500;

    private const MAX_SETS = 200;

    /**
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public static function clean(array $input): array
    {
        $meta = RecordMeta::check($input);
        if (JsCompat::truthy($input['deleted'] ?? null)) {
            return $meta + ['deleted' => true];
        }

        $startedAt = RecordMeta::moment($input['startedAt'] ?? null);
        // A missing key is undefined in JavaScript (NaN, rejected), an explicit null is 0 (accepted).
        $elapsed = array_key_exists('elapsed', $input) ? JsCompat::roundedInt($input['elapsed']) : null;
        $planned = array_key_exists('planned', $input) ? JsCompat::roundedInt($input['planned']) : null;
        if ($startedAt === null) {
            throw new InvalidRecord('Ongeldige starttijd');
        }
        if ($elapsed === null || $elapsed < 0 || $elapsed > 24 * 3600) {
            throw new InvalidRecord('Ongeldige duur');
        }
        if ($planned === null || $planned < 0 || $planned > 24 * 3600) {
            throw new InvalidRecord('Ongeldige geplande duur');
        }

        return $meta + [
            'trainingId' => RecordMeta::idOrNull($input['trainingId'] ?? null),
            'name' => JsCompat::text(JsCompat::truthy($input['name'] ?? null) ? $input['name'] : 'Training', 80) ?: 'Training',
            'startedAt' => $startedAt,
            'elapsed' => $elapsed,
            'planned' => $planned,
            'completed' => JsCompat::truthy($input['completed'] ?? null),
        ] + self::cleanLog($input) + [
            'distance' => self::optionalInt($input['distance'] ?? null, 100, 200000, 'afstand'),
            'avgHr' => self::optionalInt($input['avgHr'] ?? null, 60, 230, 'gemiddelde hartslag'),
            'stepLog' => self::cleanStepLog($input['stepLog'] ?? null),
            'activityId' => RecordMeta::idOrNull($input['activityId'] ?? null),
        ] + (($sport = Sport::fromClient($input['sport'] ?? null)) !== null ? ['sport' => $sport->value] : [])
            + (($sets = self::cleanSets($input['sets'] ?? null)) !== [] ? ['sets' => $sets] : [])
            + (in_array($input['duo'] ?? null, self::DUO_ROLES, true) ? ['duo' => $input['duo']] : []);
    }

    /**
     * Sets of a strength training, in the order they were done; empty when there are none.
     *
     * @return list<array{exercise: string, reps: int, kg: float|null}>
     */
    private static function cleanSets(mixed $input): array
    {
        if ($input === null) {
            return [];
        }
        if (! is_array($input) || ! array_is_list($input) || count($input) > self::MAX_SETS) {
            throw new InvalidRecord('Ongeldige sets');
        }
        $sets = [];
        foreach ($input as $set) {
            $exercise = is_array($set) && is_string($set['exercise'] ?? null) ? JsCompat::text($set['exercise'], 60) : '';
            $reps = is_array($set) ? self::intIn($set['reps'] ?? null, 1, 1000) : null;
            $kg = is_array($set) ? ($set['kg'] ?? null) : null;
            if ($exercise === '' || ! is_int($reps) || ($kg !== null && (! (is_int($kg) || is_float($kg)) || $kg <= 0 || $kg > 1000))) {
                throw new InvalidRecord('Ongeldige set');
            }
            $sets[] = ['exercise' => $exercise, 'reps' => $reps, 'kg' => $kg === null ? null : round((float) $kg, 2)];
        }

        return $sets;
    }

    /**
     * Training diary fields; null = not filled in.
     *
     * @param  array<string, mixed>  $input
     * @return array{rpe: ?int, note: ?string, painArea: ?string, painLevel: ?int}
     */
    private static function cleanLog(array $input): array
    {
        $rpe = self::intIn($input['rpe'] ?? null, 1, 10);
        if ($rpe === false) {
            throw new InvalidRecord('Ongeldige RPE (1-10)');
        }
        $painArea = JsCompat::truthy($input['painArea'] ?? null) && is_scalar($input['painArea']) ? (string) $input['painArea'] : null;
        if ($painArea !== null && ! in_array($painArea, self::PAIN_AREAS, true)) {
            throw new InvalidRecord('Onbekende pijnplek');
        }
        $painLevel = self::intIn($input['painLevel'] ?? null, 1, 10);
        if ($painLevel === false) {
            throw new InvalidRecord('Ongeldige pijnscore (1-10)');
        }
        if ($painArea === null) {
            $painLevel = null;
        } elseif ($painLevel === null) {
            $painLevel = 1;
        }
        $note = JsCompat::truthy($input['note'] ?? null) ? JsCompat::multiline($input['note'], self::NOTE_LENGTH) : '';

        return ['rpe' => $rpe, 'note' => $note === '' ? null : $note, 'painArea' => $painArea, 'painLevel' => $painLevel];
    }

    /**
     * Integer in range, null when empty, false when invalid (mirrors intIn in stats.js).
     */
    private static function intIn(mixed $value, int $min, int $max): int|false|null
    {
        if ($value === null || $value === '') {
            return null;
        }
        $number = JsCompat::wholeNumber($value);

        return $number !== null && $number >= $min && $number <= $max ? $number : false;
    }

    private static function optionalInt(mixed $value, int $min, int $max, string $label): ?int
    {
        if ($value === null || $value === '') {
            return null;
        }
        $number = JsCompat::roundedInt($value);
        if ($number === null || $number < $min || $number > $max) {
            throw new InvalidRecord("Ongeldige {$label}");
        }

        return $number;
    }

    /**
     * Step log of a run: the steps walked and the moments the clock ran or stood still (see Analysis.stepLogFromRun).
     *
     * @return array{steps: list<array<string, mixed>>, marks: list<array{int, int, int}>}|null
     */
    private static function cleanStepLog(mixed $input): ?array
    {
        if ($input === null) {
            return null;
        }
        if (! is_array($input) || ! isset($input['steps'], $input['marks']) || ! is_array($input['steps']) || ! is_array($input['marks'])
            || ! array_is_list($input['steps']) || ! array_is_list($input['marks'])) {
            throw new InvalidRecord('Ongeldig stappenlogboek');
        }
        if (count($input['steps']) > 300 || count($input['marks']) > 400) {
            throw new InvalidRecord('Stappenlogboek te groot');
        }

        $steps = [];
        foreach ($input['steps'] as $step) {
            $steps[] = self::cleanLogStep($step);
        }
        $marks = [];
        foreach ($input['marks'] as $mark) {
            $marks[] = self::cleanMark($mark);
        }

        return ['steps' => $steps, 'marks' => $marks];
    }

    /**
     * @return array<string, mixed>
     */
    private static function cleanLogStep(mixed $step): array
    {
        $kind = is_array($step) ? ($step['kind'] ?? null) : null;
        $duration = is_array($step) ? JsCompat::roundedInt($step['duration'] ?? null) : null;
        if (! is_array($step) || ! is_string($kind) || ! in_array($kind, TrainingCleaner::KINDS, true) || $duration === null || $duration < 1 || $duration > 6 * 3600) {
            throw new InvalidRecord('Ongeldige stap in stappenlogboek');
        }
        $out = ['kind' => $kind, 'duration' => $duration];
        if (JsCompat::truthy($step['label'] ?? null)) {
            $out['label'] = JsCompat::text($step['label'], 60);
        }
        if (JsCompat::truthy($step['distance'] ?? null)) {
            $out['distance'] = self::optionalInt($step['distance'], 10, 100000, 'stapafstand');
        }
        if (JsCompat::truthy($step['target'] ?? null)) {
            $out['target'] = JsCompat::text($step['target'], 20);
        }
        $rep = $step['rep'] ?? null;
        $reps = $step['reps'] ?? null;
        if (JsCompat::isInteger($rep) && JsCompat::isInteger($reps) && $rep >= 1 && $reps <= 100) {
            $out['rep'] = $rep;
            $out['reps'] = $reps;
        }

        return $out;
    }

    /**
     * @return array{int, int, int}
     */
    private static function cleanMark(mixed $mark): array
    {
        if (! is_array($mark) || ! array_is_list($mark) || count($mark) !== 3) {
            throw new InvalidRecord('Ongeldig moment in stappenlogboek');
        }
        $wall = RecordMeta::moment($mark[0]);
        $elapsed = JsCompat::number($mark[1]);
        $running = JsCompat::number($mark[2]);
        if ($wall === null || ! is_finite($elapsed) || abs($elapsed) > 24 * 3600 * 1000) {
            throw new InvalidRecord('Ongeldig moment in stappenlogboek');
        }

        return [$wall, (int) floor($elapsed + 0.5), $running !== 0.0 && ! is_nan($running) ? 1 : 0];
    }
}
