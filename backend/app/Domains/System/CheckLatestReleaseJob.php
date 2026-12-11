<?php

namespace App\Domains\System;

use Illuminate\Contracts\Queue\ShouldBeUnique;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;

/** Looks up the newest release: hourly from the scheduler and on the "check now" button. */
final class CheckLatestReleaseJob implements ShouldBeUnique, ShouldQueue
{
    use Dispatchable;
    use Queueable;

    public int $tries = 1;

    public int $uniqueFor = 30;

    public function handle(LatestRelease $latest): void
    {
        $latest->refresh();
    }
}
