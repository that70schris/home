import { Namespace } from '@pulumi/kubernetes/core/v1'
import { ResourceOptions } from '@pulumi/pulumi'
import { merge } from 'lodash'
import { Talos } from '../../Talos'
import { _Cluster, ClusterArgs } from '../_Cluster'

export interface _TalosClusterOptions extends ResourceOptions {
  talos: Talos
}

export class _TalosCluster extends _Cluster {

  constructor(
    public name: string,
    public args: ClusterArgs,
    public opts: _TalosClusterOptions,
  ) {
    super(name, merge({
      host: opts.talos.host,
      ip: opts.talos.host,
    }, args), merge(opts, {
      parent: opts.talos,
    }, opts))

    new Namespace('default', {
      metadata: {
        name: 'default',
        labels: {
          'pod-security.kubernetes.io/enforce': 'privileged',
          'pod-security.kubernetes.io/audit': 'restricted',
          'pod-security.kubernetes.io/warn': 'baseline',
        },
      },
    }, {
      retainOnDelete: true,
      import: 'default',
    })
  }

}
