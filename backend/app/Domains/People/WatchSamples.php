<?php

namespace App\Domains\People;

/**
 * Reads health samples as the Shortcuts app sends them: values, start times and sources as three texts with one sample per line,
 * in the same order. Pure functions, no I/O.
 *
 * @phpstan-type Sample array{at: int, value: float, source: string}
 */
final class WatchSamples
{
    private const MAX_LINES = 60_000;

    private const TIME = '/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/';

    /**
     * @return list<Sample> in order of time; empty when nothing was sent
     *
     * @throws UnreadableSamples
     */
    public static function read(mixed $values, mixed $times, mixed $sources, string $label): array
    {
        [$values, $times, $sources] = [self::lines($values), self::lines($times), self::lines($sources)];
        $count = count($values);
        if ($count > self::MAX_LINES) {
            throw new UnreadableSamples($label.': te veel metingen in één keer. Laat de opdracht alleen de laatste 3 dagen zoeken.');
        }
        if ($count !== count($times) || $count !== count($sources)) {
            throw new UnreadableSamples(sprintf('%s: %d waarden, %d tijden en %d bronnen. Kijk in de opdracht of elk veld de juiste variabele heeft.', $label, $count, count($times), count($sources)));
        }
        $samples = [];
        foreach ($values as $index => $value) {
            // The phone writes numbers in its own language, sometimes with the unit behind it: "0,012 km".
            if (preg_match('/^\d{1,6}(?:[.,]\d{1,20})?(?=$|\s)/', $value, $number) !== 1) {
                throw new UnreadableSamples($label.': een waarde is geen getal. Kies in de opdracht bij dit veld "Waarde".');
            }
            $at = preg_match(self::TIME, $times[$index]) === 1 ? strtotime($times[$index]) : false;
            if ($at === false) {
                throw new UnreadableSamples($label.': een tijd is niet leesbaar. Zet de datumnotatie in de opdracht op ISO 8601, met tijd.');
            }
            $samples[] = ['at' => $at, 'value' => (float) str_replace(',', '.', $number[0]), 'source' => mb_substr($sources[$index], 0, 100)];
        }
        usort($samples, static fn (array $a, array $b): int => $a['at'] <=> $b['at']);

        return $samples;
    }

    /**
     * @return list<string>
     */
    private static function lines(mixed $text): array
    {
        if (is_array($text)) {
            $text = implode("\n", array_map(static fn (mixed $line): string => is_scalar($line) ? (string) $line : '', $text));
        }
        $text = is_scalar($text) ? trim((string) $text) : '';

        return $text === '' ? [] : array_map(trim(...), explode("\n", $text));
    }
}
