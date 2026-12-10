<?php

namespace App\Domains\Push;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Foundation\Queue\Queueable;

/** Every minute: sends the notifications that are due (training day, Sunday question, load warning). */
final class SendDuePushJob implements ShouldQueue
{
    use Dispatchable;
    use Queueable;

    public int $tries = 1;

    public function handle(PushService $push): void
    {
        $push->tick();
    }
}
