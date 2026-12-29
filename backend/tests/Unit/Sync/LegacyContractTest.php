<?php

namespace Tests\Unit\Sync;

use App\Domains\Activities\ActivityCleaner;
use App\Domains\History\HistoryCleaner;
use App\Domains\Profile\ProfileCleaner;
use App\Domains\Trainings\TrainingCleaner;
use App\Support\Sync\InvalidRecord;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The PHP cleaners must accept and reject exactly what the previous (Node) validation did, and return the same record.
 * The cases and their expected output are generated from the old code: tests/Fixtures/generate-legacy-contract.cjs.
 */
final class LegacyContractTest extends TestCase
{
    /**
     * @return iterable<string, array{string, array<string, mixed>, bool, mixed}>
     */
    public static function cases(): iterable
    {
        /** @var list<array{collection: string, input: array<string, mixed>, ok: bool, output?: mixed, error?: string}> $cases */
        $cases = json_decode((string) file_get_contents(dirname(__DIR__, 2).'/Fixtures/legacy-contract.json'), true);
        foreach ($cases as $index => $case) {
            yield sprintf('%03d %s %s', $index, $case['collection'], $case['ok'] ? 'ok' : 'rejected') => [
                $case['collection'], $case['input'], $case['ok'], $case['ok'] ? ($case['output'] ?? null) : ($case['error'] ?? ''),
            ];
        }
    }

    /**
     * @param  array<string, mixed>  $input
     */
    #[DataProvider('cases')]
    public function test_matches_the_previous_implementation(string $collection, array $input, bool $ok, mixed $expected): void
    {
        $clean = match ($collection) {
            'trainings' => TrainingCleaner::clean(...),
            'history' => HistoryCleaner::clean(...),
            'profile' => ProfileCleaner::clean(...),
            'activities' => ActivityCleaner::clean(...),
            default => throw new \InvalidArgumentException('Unknown collection '.$collection),
        };

        if (! $ok) {
            $this->expectException(InvalidRecord::class);
            $clean($input);

            return;
        }

        // Known quirk of the old code, deliberately not copied: a run without trainingId was stored as the text "undefined"
        // (String(undefined) passes the id pattern). The new code stores null.
        if (is_array($expected) && ($expected['trainingId'] ?? null) === 'undefined' && ! array_key_exists('trainingId', $input)) {
            $expected['trainingId'] = null;
        }

        // The old code put a note on one line; the new code keeps the line breaks the runner typed.
        if ($collection === 'history' && is_array($expected) && is_string($input['note'] ?? null) && str_contains($input['note'], "\n")) {
            $expected['note'] = trim($input['note']);
        }

        $this->assertSame(self::canonical($expected), self::canonical($clean($input)));
    }

    private static function canonical(mixed $value): string
    {
        return (string) json_encode(self::normalise($value), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    private static function normalise(mixed $value): mixed
    {
        if (is_float($value) && floor($value) === $value) {
            return (int) $value;
        }
        if (! is_array($value)) {
            return $value;
        }
        if (array_is_list($value)) {
            return array_map(self::normalise(...), $value);
        }
        $out = [];
        foreach ($value as $key => $item) {
            $out[(string) $key] = self::normalise($item);
        }
        ksort($out, SORT_STRING);

        return $out;
    }
}
