<?php

namespace Tests\Unit\People;

use App\Domains\People\UnreadableSamples;
use App\Domains\People\WatchSamples;
use App\Domains\People\WorkoutFinder;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class WorkoutFinderTest extends TestCase
{
    private const START = 1_798_480_800;

    /**
     * @return list<array{at: int, value: float, source: string}>
     */
    private static function every(int $step, int $from, int $to, float $value, string $source = 'Apple Watch'): array
    {
        return array_map(static fn (int $at): array => ['at' => self::START + $at, 'value' => $value, 'source' => $source], range($from, $to, $step));
    }

    public function test_a_dense_series_between_background_measurements_is_a_workout(): void
    {
        $heart = [...self::every(300, -3000, -300, 70), ...self::every(5, 0, 1800, 150), ...self::every(300, 2200, 6000, 80)];
        $found = WorkoutFinder::find($heart, self::every(5, 5, 1800, 0.0125));
        $this->assertCount(1, $found);
        $this->assertSame([self::START, self::START + 1800, 'run', 4500, 150, 150], [$found[0]['start'], $found[0]['end'], $found[0]['sport'], $found[0]['distance'], $found[0]['avgHr'], $found[0]['maxHr']]);
        $this->assertSame([0, 5, 10], array_slice($found[0]['streams']['t'], 0, 3));
        $this->assertSame([0.0, 12.5, 25.0], array_slice($found[0]['streams']['d'], 0, 3));
    }

    public function test_the_recovery_after_the_workout_is_left_out(): void
    {
        $found = WorkoutFinder::find(self::every(5, 0, 1980, 150), [...self::every(5, 5, 1800, 0.0125), ...self::every(60, 1860, 1980, 0.01)]);
        $this->assertSame(self::START + 1800, $found[0]['end'] ?? null);
    }

    public function test_steps_of_the_iphone_and_workouts_of_other_apps_do_not_count(): void
    {
        $found = WorkoutFinder::find(
            [...self::every(5, 0, 1800, 150), ...self::every(5, 0, 1800, 170, 'Connect')],
            [...self::every(5, 5, 1800, 0.0125), ...self::every(5, 5, 1800, 0.02, 'iPhone')],
        );
        $this->assertCount(1, $found);
        $this->assertSame([4500, 150], [$found[0]['distance'], $found[0]['avgHr']]);
    }

    public function test_sport_follows_from_the_speed(): void
    {
        $this->assertSame('walk', WorkoutFinder::find(self::every(5, 0, 1800, 110), self::every(5, 5, 1800, 0.007))[0]['sport'] ?? null);
        $strength = WorkoutFinder::find(self::every(5, 0, 1800, 110), [])[0] ?? null;
        $this->assertSame(['other', null], [$strength['sport'] ?? null, $strength['distance'] ?? null]);
    }

    public function test_short_or_sparse_series_are_no_workout(): void
    {
        $this->assertSame([], WorkoutFinder::find(self::every(5, 0, 300, 120), []));
        $this->assertSame([], WorkoutFinder::find(self::every(60, 0, 3600, 90), []));
        $this->assertSame([], WorkoutFinder::find([], []));
    }

    public function test_lines_in_the_language_of_the_phone(): void
    {
        $samples = WatchSamples::read("0,0125\n0.02 km\n", "2026-12-28T19:00:05+01:00\n2026-12-28T19:00:00+01:00", "Apple Watch van Test\nApple\u{00A0}Watch", 'Afstand');
        $this->assertSame([0.02, 0.0125], array_column($samples, 'value'));
        $this->assertSame([self::START, self::START + 5], array_column($samples, 'at'));
        $this->assertSame([], WatchSamples::read('', null, "\n", 'Afstand'));
    }

    #[DataProvider('unreadable')]
    public function test_what_cannot_be_read_says_what_to_change(string $values, string $times, string $hint): void
    {
        $this->expectException(UnreadableSamples::class);
        $this->expectExceptionMessage($hint);
        WatchSamples::read($values, $times, 'Watch', 'Hartslag');
    }

    /**
     * @return list<array{string, string, string}>
     */
    public static function unreadable(): array
    {
        return [
            ["120\n121", '2026-12-28T19:00:05+01:00', '2 waarden, 1 tijden'],
            ['Hartslag', '2026-12-28T19:00:05+01:00', 'geen getal'],
            ['120', '28 dec 2026 om 19:00', 'ISO 8601'],
        ];
    }
}
