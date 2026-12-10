<?php

namespace Tests\Unit\Strava;

use App\Domains\Strava\AutoLinker;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The PHP port must give exactly what the previous implementation gave: autolink-contract.json holds inputs and
 * the output of planAutoLinks (generate-autolink.cjs).
 */
final class AutoLinkerTest extends TestCase
{
    /**
     * @return iterable<string, array{0: array<string, mixed>, 1: int, 2: string, 3: list<array<string, mixed>>}>
     */
    public static function cases(): iterable
    {
        $path = dirname(__DIR__, 2).'/Fixtures/autolink-contract.json';
        $data = json_decode((string) file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
        /** @var array<string, array{snapshot: array<string, mixed>, now: int, timeZone: string, expected: list<array<string, mixed>>}> $cases */
        $cases = is_array($data) ? $data : [];
        foreach ($cases as $name => $case) {
            yield (string) $name => [$case['snapshot'], $case['now'], $case['timeZone'], $case['expected']];
        }
    }

    /**
     * @param  array<string, mixed>  $snapshot
     * @param  list<array<string, mixed>>  $expected
     */
    #[DataProvider('cases')]
    public function test_matches_the_previous_implementation(array $snapshot, int $now, string $timeZone, array $expected): void
    {
        $history = is_array($snapshot['history'] ?? null) ? $snapshot['history'] : [];
        $existing = [];
        foreach ($history as $h) {
            if (is_array($h) && is_string($h['id'] ?? null)) {
                $existing[$h['id']] = true;
            }
        }

        $this->assertEquals($expected, AutoLinker::plan($snapshot, $now, $timeZone, $existing));
    }
}
