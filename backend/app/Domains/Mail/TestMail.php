<?php

namespace App\Domains\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;

final class TestMail extends Mailable implements ShouldQueue
{
    use Queueable;

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Workout tracker: testmail');
    }

    public function content(): Content
    {
        return new Content(htmlString: '<p>De mailkoppeling van Workout tracker werkt.</p>');
    }
}
