<?php

namespace Tests\Unit\Garmin;

use App\Domains\Garmin\FitActivity;
use App\Domains\Garmin\FitArchive;
use App\Domains\Garmin\FitFile;
use PHPUnit\Framework\TestCase;

/** The fixtures are synthetic recordings written with the encoder of Garmin's own FIT SDK. */
final class FitActivityTest extends TestCase
{
    /** 2026-12-01 07:00:00 UTC, the start of every fixture. */
    private const START_MS = 1_796_108_400_000;

    private function fit(string $name): string
    {
        $zip = file_get_contents(dirname(__DIR__, 2)."/Fixtures/garmin/{$name}.zip");
        $this->assertIsString($zip);
        $fit = FitArchive::extract($zip);
        $this->assertNotNull($fit);

        return $fit;
    }

    public function test_run_gives_streams_and_laps(): void
    {
        $result = FitActivity::read($this->fit('run'), self::START_MS, 600);
        $streams = $result['streams'] ?? null;
        $this->assertNotNull($streams);
        // 601 seconds minus a pause of 29.
        $this->assertCount(572, $streams['t']);
        $this->assertSame([0, 1, 200, 230, 600], [$streams['t'][0], $streams['t'][1], $streams['t'][200], $streams['t'][201], $streams['t'][571]]);
        $this->assertSame(1800.0, $streams['d'][571]);
        $this->assertNull($streams['hr'][0] ?? null);
        $this->assertSame(150, $streams['hr'][571] ?? null);
        $this->assertSame(82, $streams['cad'][10] ?? null);
        $this->assertEqualsWithDelta(18.4, $streams['alt'][571] ?? null, 0.11);
        $this->assertCount(572, $streams['ll'] ?? []);
        $this->assertSame([52.5001, 5.99995], $streams['ll'][0] ?? null);
        $this->assertSame([52.512, 5.994], $streams['ll'][571] ?? null);
        $this->assertSame([
            ['start' => 0, 'end' => 300, 'distance' => 900, 'name' => null],
            ['start' => 300, 'end' => 600, 'distance' => 900, 'name' => null],
        ], $result['laps'] ?? null);
    }

    public function test_power_per_second(): void
    {
        // Record with timestamp (uint32), distance (uint32) and power (uint16); 0xFFFF is "not measured".
        $data = "\x40\x00\x00\x14\x00\x03\xFD\x04\x86\x05\x04\x86\x07\x02\x84";
        foreach ([[1000, 0, 250], [1001, 300, 0xFFFF], [1002, 600, 262]] as [$time, $distance, $power]) {
            $data .= "\x00".pack('VVv', $time, $distance, $power);
        }
        $fit = "\x0E\x20\x00\x00".pack('V', strlen($data)).'.FIT'."\x00\x00".$data;
        $this->assertSame([250, null, 262], FitActivity::read($fit, self::START_MS, 600)['streams']['pw'] ?? null);
    }

    public function test_leg_of_a_multisport_recording_starts_at_zero(): void
    {
        $result = FitActivity::read($this->fit('multisport'), self::START_MS + 300_000, 300);
        $streams = $result['streams'] ?? null;
        $this->assertNotNull($streams);
        $this->assertSame(0, $streams['t'][0]);
        $this->assertSame(0.0, $streams['d'][0]);
        $this->assertSame(2400.0, $streams['d'][300]);
        $this->assertNull($streams['ll']);
        $this->assertSame([[0, 150], [150, 300]], array_map(static fn (array $lap): array => [$lap['start'], $lap['end']], $result['laps'] ?? []));
    }

    public function test_recording_without_distance_has_no_streams(): void
    {
        $this->assertSame(['streams' => null, 'laps' => null], FitActivity::read($this->fit('strength'), self::START_MS, 60));
    }

    public function test_other_and_broken_files(): void
    {
        $this->assertNull(FitActivity::read('<gpx></gpx>', self::START_MS, 600));
        $this->assertNull(FitArchive::extract('<gpx></gpx>'));
        $this->assertNull(FitArchive::extract("PK\x05\x06".str_repeat("\xFF", 18)));
        $fit = $this->fit('run');
        $this->assertSame($fit, FitArchive::extract($fit));
        // A recording that breaks off keeps what is there.
        $half = FitActivity::read(substr($fit, 0, intdiv(strlen($fit), 2)), self::START_MS, 600);
        $this->assertGreaterThan(200, count($half['streams']['t'] ?? []));
    }

    public function test_compressed_times_big_endian_and_developer_fields(): void
    {
        // Definition of local message 0: record, big endian, timestamp (uint32) and heart rate (uint8), one developer field of 2 bytes.
        $data = "\x60\x00\x01\x00\x14\x02\xFD\x04\x86\x03\x01\x02\x01\x00\x02\x00".
            "\x00".pack('N', 1000)."\x78\xAA\xBB".
            // Definition of local message 1: heart rate only; its time comes from the header (offset 5: 1000 is 8 mod 32, so 1029).
            "\x41\x00\x00\x14\x00\x01\x03\x01\x02".
            "\xA5\x79";
        $fit = "\x0E\x20\x00\x00".pack('V', strlen($data)).'.FIT'."\x00\x00".$data;
        $this->assertSame([[FitFile::TIMESTAMP => 1000, 3 => 120], [3 => 121, FitFile::TIMESTAMP => 1029]], FitFile::messages($fit)[FitFile::RECORD] ?? null);
    }
}
