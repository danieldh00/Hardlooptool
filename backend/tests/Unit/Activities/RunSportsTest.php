<?php

namespace Tests\Unit\Activities;

use App\Domains\Activities\RunSports;
use PHPUnit\Framework\TestCase;

final class RunSportsTest extends TestCase
{
    public function test_only_run_sports_and_untyped_activities_count_as_runs(): void
    {
        $this->assertTrue(RunSports::isRun(['sport' => 'Run']));
        $this->assertTrue(RunSports::isRun(['sport' => 'TrailRun']));
        $this->assertTrue(RunSports::isRun([]));
        $this->assertTrue(RunSports::isRun(['sport' => 'run']));
        $this->assertFalse(RunSports::isRun(['sport' => 'strength']));
        $this->assertFalse(RunSports::isRun(['sport' => 'Ride']));
        $this->assertFalse(RunSports::isRun(['sport' => 'Walk']));
        $this->assertSame([['sport' => 'Run']], RunSports::onlyRuns([['sport' => 'Run'], ['sport' => 'Ride']]));
    }
}
