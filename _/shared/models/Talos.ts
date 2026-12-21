import { local } from '@pulumi/command'
import { interpolate } from '@pulumi/pulumi'
import * as talos from '@pulumiverse/talos'
import { readFileSync, writeFileSync } from 'fs'
import { merge } from 'lodash'
import * as yaml from 'yaml'
import { twingate } from '../../home.lab'
import { once } from '../decorators'
import { Twingate } from '../models/twingate'
import { _TwingateResource } from '../models/twingate/resource'

export class Talos {
  kubeVersion = 'v1.37.1'
  talosVersion = 'v1.14.8'

  constructor(
    public name: string,
    public host: string = `${name}.home.lab`,
  ) {
    this.schematic
    this.bootstrap
    this.secrets.clientConfiguration.apply((config) => {
      try {
        const path = './.talos/config'
        const _config = yaml.parse(readFileSync(path, 'utf8'))
        _config.contexts.berry = merge(
          _config.contexts.berry,
          {
            ca: config.caCertificate,
            crt: config.clientCertificate,
            key: config.clientKey,
            endpoints: [
              this.host,
            ],
          },
        )

        writeFileSync(
          path,
          yaml.stringify(_config),
        )
      } catch (err) {
        console.log(err)
      }
    })

    // for remote access later
    new _TwingateResource(`_${name}`, {
      gate: twingate,
      address: host,
      accessGroups: [
        Twingate.groups.admin,
      ],
      tcp: [
        50000,
        6443,
      ],
    })
  }

  @once
  get schematic() {
    return new talos.imagefactory.Schematic(this.name, {
      schematic: yaml.stringify({
        overlay: {
          image: 'siderolabs/sbc-raspberrypi',
          name: 'rpi_5',
        },
        customization: {
          extraKernelArgs: [
            'talos.dashboard.disabled=1',
          ],
          systemExtensions: {
            officialExtensions: [
              'siderolabs/iscsi-tools',
              'siderolabs/util-linux-tools',
            ],
          },
        },
      }),
    })
  }

  @once
  get image() {
    return interpolate`factory.talos.dev/installer/${this.schematic.id}:${this.talosVersion}`
  }

  @once
  get secrets() {
    return new talos.machine.Secrets(this.name, {
      talosVersion: this.talosVersion,
    })
  }

  @once
  get config() {
    return talos.machine.getConfigurationOutput({
      clusterEndpoint: `https://${this.host}:6443`,
      clusterName: this.name,
      machineType: 'controlplane',
      machineSecrets: this.secrets.machineSecrets,
      talosVersion: this.talosVersion,
    })
  }

  @once
  get apply() {
    return talos.machine.getDisksOutput({
      clientConfiguration: this.secrets.clientConfiguration,
      node: this.host,
    }).apply((output) => {
      const disk = output.disks.find((disk) => {
        return disk.transport == 'nvme'
      })

      return new talos.machine.ConfigurationApply(this.name, {
        clientConfiguration: this.secrets.clientConfiguration,
        machineConfigurationInput: this.config.machineConfiguration,
        node: this.host,
        configPatches: [
          {
            cluster: {
              allowSchedulingOnControlPlanes: true,
            },
            machine: {
              certSANs: [
                this.host,
              ],
              features: {
                hostDNS: {
                  enabled: true,
                },
              },
              install: {
                disk: disk?.devPath,
                image: this.image,
                wipe: true,
              },
            },
          },
          {
            apiVersion: 'v1alpha1',
            kind: 'UserVolumeConfig',
            name: 'local',
            provisioning: {
              minSize: '100GB',
              maxSize: '100GB',
              diskSelector: {
                match: 'disk.transport == "nvme"',
              },
            },
          },

        ].map((asdf) => {
          return JSON.stringify(asdf)
        }),
        timeouts: {
          create: '10s',
          update: '10s',
          delete: '10s',
        },
      }, {
        dependsOn: [
          this.secrets,
        ],
      })
    })
  }

  @once
  get bootstrap() {
    return new talos.machine.Bootstrap(this.name, {
      clientConfiguration: this.secrets.clientConfiguration,
      endpoint: this.host,
      node: this.host,
      timeouts: {
        create: '1m',
      },
    }, {
      dependsOn: [
        this.apply,
      ],
    })
  }

  @once
  get upgrade() {
    return new local.Command(`${this.name}-upgrade`, {
      create: interpolate`talosctl -n ${this.host} upgrade --image ${this.image} --wait`,
      triggers: [
        this.image,
      ],
    }, {
      dependsOn: [
        this.bootstrap,
      ],
    })
  }

}
