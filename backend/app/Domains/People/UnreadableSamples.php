<?php

namespace App\Domains\People;

use RuntimeException;

/** The shortcut on the phone sent something that cannot be read. The message is Dutch UI text that says what to change. */
final class UnreadableSamples extends RuntimeException {}
