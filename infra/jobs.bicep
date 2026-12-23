targetScope = 'resourceGroup'

// Standalone worker option for an approved existing registry + network.
// No role grants or data access. Even scheduled rehearsal uses invented records.
@minLength(3)
@maxLength(18)
param namePrefix string
param location string = resourceGroup().location
param registryName string
@minLength(64)
@maxLength(64)
@description('Lowercase hex SHA-256 registry manifest digest, never the local config ID.')
param manifestSha256 string
param pullIdentityName string
param qualityIdentityName string
param wasteIdentityName string
@description('Resource ID of a pre-reviewed VNet-integrated environment, or empty to use a new internal environment.')
param existingEnvironmentId string = ''
@description('Dedicated delegated subnet required for new environments.')
param delegatedSubnetId string = ''
@description('Synthetic schedules only. Off by default. No real connector configuration.')
param scheduledRehearsal bool = false
param workspaceResourceId string

var feeds = [
  { name: 'quality', cron: '*/15 * * * *', identity: qualityIdentityName }
  { name: 'waste', cron: '0 * * * *', identity: wasteIdentityName }
]
var createEnvironment = empty(existingEnvironmentId)
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: registryName
}
resource pull 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: pullIdentityName
}
resource runtime 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = [for f in feeds: {
  name: f.identity
}]
resource managed 'Microsoft.App/managedEnvironments@2025-07-01' = if (createEnvironment) {
  name: '${namePrefix}-jobs'
  location: location
  properties: {
    publicNetworkAccess: 'Disabled'
    vnetConfiguration: {
      internal: true
      infrastructureSubnetId: delegatedSubnetId
    }
    workloadProfiles: [
      { name: 'Consumption', workloadProfileType: 'Consumption' }
    ]
    appLogsConfiguration: { destination: 'azure-monitor' }
  }
}
resource logging 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = if (createEnvironment) {
  name: 'worker-logs'
  scope: managed
  properties: {
    workspaceId: workspaceResourceId
    logAnalyticsDestinationType: 'Dedicated'
    logs: [
      { category: 'ContainerAppConsoleLogs', enabled: true }
      { category: 'ContainerAppSystemLogs', enabled: true }
    ]
  }
}

resource jobs 'Microsoft.App/jobs@2025-07-01' = [for (f, i) in feeds: {
  name: '${namePrefix}-${f.name}'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${pull.id}': {}
      '${runtime[i].id}': {}
    }
  }
  properties: {
    environmentId: createEnvironment ? managed.id : existingEnvironmentId
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: scheduledRehearsal ? 'Schedule' : 'Manual'
      replicaTimeout: 600
      replicaRetryLimit: 0
      manualTriggerConfig: scheduledRehearsal ? null : {
        parallelism: 1
        replicaCompletionCount: 1
      }
      scheduleTriggerConfig: scheduledRehearsal ? {
        cronExpression: f.cron
        parallelism: 1
        replicaCompletionCount: 1
      } : null
      registries: [
        { server: registry.properties.loginServer, identity: pull.id }
      ]
      identitySettings: [
        { identity: pull.id, lifecycle: 'None' }
        { identity: runtime[i].id, lifecycle: 'None' }
      ]
    }
    template: {
      containers: [
        {
          name: 'worker'
          image: '${registry.properties.loginServer}/report-worker@sha256:${manifestSha256}'
          args: [
            '--feed'
            f.name
            '--mode'
            'synthetic'
          ]
          env: [
            { name: 'APP_MODE', value: 'synthetic' }
            { name: 'CONNECTOR_MODE', value: 'disabled' }
          ]
          resources: { cpu: json('1.0'), memory: '2Gi' }
        }
      ]
    }
  }
}]
