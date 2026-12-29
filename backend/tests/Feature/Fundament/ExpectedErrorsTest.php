<?php

namespace Tests\Feature\Fundament;

use App\Domains\Admin\AdminError;
use App\Domains\Calendar\CalendarException;
use App\Domains\Garmin\GarminException;
use App\Domains\Strava\StravaException;
use App\Support\Sync\InvalidRecord;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Event;
use PHPUnit\Framework\Attributes\TestWith;
use Tests\TestCase;
use Throwable;

/** The health check on the server raises an alarm on one ERROR line, so expected refusals must not write one. */
final class ExpectedErrorsTest extends TestCase
{
    #[TestWith(['text/html'])]
    #[TestWith(['*/*'])]
    #[TestWith(['application/json'])]
    public function test_guest_gets_a_401_whatever_it_accepts(string $accept): void
    {
        $levels = $this->loggedLevels();

        $this->get('/api/me', ['Accept' => $accept])->assertUnauthorized()->assertHeader('Content-Type', 'application/json');
        $this->assertSame([], $levels->getArrayCopy());
    }

    public function test_expected_refusals_are_not_logged_as_an_error(): void
    {
        $levels = $this->loggedLevels();
        $expected = [
            new AdminError(412, 'conflict'), new InvalidRecord('Ongeldig id'), new StravaException('x', 409, 'not_connected'),
            new GarminException('x', 409, 'not_connected'), new CalendarException('x', 409, 'busy'),
        ];

        foreach ($expected as $exception) {
            $this->reportIt($exception);
        }
        $this->assertSame(['warning', 'warning', 'warning'], $levels->getArrayCopy());

        $this->reportIt(new \RuntimeException('echt stuk'));
        $this->assertSame('error', $levels[3]);
    }

    private function reportIt(Throwable $exception): void
    {
        app(ExceptionHandler::class)->report($exception);
    }

    /**
     * @return \ArrayObject<int, string>
     */
    private function loggedLevels(): \ArrayObject
    {
        /** @var \ArrayObject<int, string> $levels */
        $levels = new \ArrayObject;
        Event::listen(MessageLogged::class, static function (MessageLogged $event) use ($levels): void {
            $levels->append($event->level);
        });

        return $levels;
    }
}
