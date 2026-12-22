<?php

namespace Kanboard\Plugin\LullAquarium;

use Kanboard\Core\Plugin\Base;

/**
 * LullAquarium — a fish-tank screensaver for Lull. Registers one saver on Lull's
 * `lull:screensavers` hook; everything else is the ES module in Assets/js, which Lull loads
 * in its overlay with its own copy of three.js. No routes, no settings, no storage.
 *
 * @author  Carmelo Santana
 * @license MIT
 */
class Plugin extends Base
{
    public function initialize()
    {
        $this->hook->on('lull:screensavers', fn () => [[
            'id' => 'aquarium',
            'name' => 'Aquarium',
            'module' => 'plugins/LullAquarium/Assets/js/aquarium.js',
            'thumbnail' => 'plugins/LullAquarium/Assets/img/aquarium.png',
            'spec' => 'plugins/LullAquarium/spec.json',
            'version' => $this->getPluginVersion(),
        ]]);
    }

    public function getPluginName(): string
    {
        return 'LullAquarium';
    }

    public function getPluginDescription(): string
    {
        return t('A calm, procedural fish-tank screensaver for Lull: five invented species schooling over sand, kelp, caustics and god rays.');
    }

    public function getPluginAuthor(): string
    {
        return 'Carmelo Santana';
    }

    // The version lives only in plugin.json; the release workflow checks the tag against it.
    public function getPluginVersion(): string
    {
        static $version;

        return $version ??= (string) (json_decode((string) file_get_contents(__DIR__.'/plugin.json'), true)['version'] ?? '');
    }

    public function getCompatibleVersion(): string
    {
        return '>=1.2.47';
    }

    public function getPluginHomepage(): string
    {
        return 'https://github.com/carmelosantana/kanboard-lull-aquarium';
    }

    public function getPluginLicense(): string
    {
        return 'MIT';
    }
}
