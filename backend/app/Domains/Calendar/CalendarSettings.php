<?php

namespace App\Domains\Calendar;

/** App registration and mailbox of the shared calendar. Holds the secret: never serialise it to a response. */
final class CalendarSettings
{
    public function __construct(
        public readonly string $tenantId,
        public readonly string $clientId,
        #[\SensitiveParameter] public readonly string $clientSecret,
        public readonly string $mailbox,
        public readonly string $calendarId = '',
        public readonly ?string $secretExpires = null,
    ) {}

    /**
     * @return array<string, string|null>
     */
    public function toArray(): array
    {
        return [
            'tenantId' => $this->tenantId,
            'clientId' => $this->clientId,
            'clientSecret' => $this->clientSecret,
            'mailbox' => $this->mailbox,
            'calendarId' => $this->calendarId,
            'secretExpires' => $this->secretExpires,
        ];
    }
}
