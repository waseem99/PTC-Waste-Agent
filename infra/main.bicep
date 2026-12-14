// Disabled, network-closed resource scaffold. No code deployment or tenant grants.
targetScope = 'resourceGroup'

@allowed(['dev','uat','prod'])
param environment string
param location string = resourceGroup().location
@minLength(3)
@maxLength(12)
param prefix string
param sqlAdminGroupName string
param sqlAdminGroupObjectId string
param tenantId string = tenant().tenantId
param webSku string = 'P1v3'
@allowed([512,2048,4096])
param functionMemoryMB int = 2048
@minValue(40)
@maxValue(1000)
param maximumFunctionInstances int = 40
param sqlCapacity int = 2
param sqlMaxBytes int = 34359738368
var suffix = uniqueString(resourceGroup().id,environment,prefix)
var root = '${prefix}-${environment}-${suffix}'
var tags = { environment: environment, release: 'not-enabled' }

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${root}-logs'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    publicNetworkAccessForIngestion: 'Disabled'
    publicNetworkAccessForQuery: 'Disabled'
  }
}
resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${root}-ai'
  location: location
  kind: 'web'
  tags: tags
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logs.id
    DisableLocalAuth: true
    publicNetworkAccessForIngestion: 'Disabled'
    publicNetworkAccessForQuery: 'Disabled'
  }
}
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'st${suffix}'
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    publicNetworkAccess: 'Disabled'
    networkAcls: { defaultAction: 'Deny', bypass: 'None' }
  }
}
resource blobs 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    isVersioningEnabled: true
    deleteRetentionPolicy: { enabled: true, days: 30 }
    containerDeleteRetentionPolicy: { enabled: true, days: 30 }
  }
}
resource packages 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'function-packages'
  properties: { publicAccess: 'None' }
}
resource archive 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobs
  name: 'source-archive'
  properties: { publicAccess: 'None' }
}
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: 'acr${suffix}'
  location: location
  tags: tags
  sku: { name: 'Premium' }
  properties: {
    adminUserEnabled: false
    publicNetworkAccess: 'Disabled'
    networkRuleSet: { defaultAction: 'Deny' }
  }
}
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: 'kv-${suffix}'
  location: location
  tags: tags
  properties: {
    tenantId: tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enablePurgeProtection: true
    softDeleteRetentionInDays: 90
    publicNetworkAccess: 'Disabled'
    networkAcls: { defaultAction: 'Deny', bypass: 'None' }
  }
}
resource sql 'Microsoft.Sql/servers@2023-08-01-preview' = {
  name: '${root}-sql'
  location: location
  tags: tags
  properties: {
    version: '12.0'
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Disabled'
    administrators: {
      administratorType: 'ActiveDirectory'
      principalType: 'Group'
      login: sqlAdminGroupName
      sid: sqlAdminGroupObjectId
      tenantId: tenantId
      azureADOnlyAuthentication: true
    }
  }
}
resource db 'Microsoft.Sql/servers/databases@2023-08-01-preview' = {
  parent: sql
  name: 'analytics'
  location: location
  sku: { name: 'GP_S_Gen5', tier: 'GeneralPurpose', family: 'Gen5', capacity: sqlCapacity }
  properties: {
    maxSizeBytes: sqlMaxBytes
    minCapacity: json('0.5')
    autoPauseDelay: 60
    requestedBackupStorageRedundancy: 'Geo'
  }
}
resource webPlan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: '${root}-web-plan'
  location: location
  kind: 'linux'
  sku: { name: webSku }
  properties: { reserved: true }
}
resource web 'Microsoft.Web/sites@2024-11-01' = {
  name: '${root}-web'
  location: location
  kind: 'app,linux,container'
  tags: tags
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: webPlan.id
    httpsOnly: true
    publicNetworkAccess: 'Disabled'
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      acrUseManagedIdentityCreds: true
      appSettings: [
        { name: 'APP_MODE', value: 'disabled' }
        { name: 'SECURED_API_REQUIRED', value: '1' }
        { name: 'DEMO_WRITE_ENABLED', value: '0' }
      ]
    }
  }
}
resource functionPlan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: '${root}-function-plan'
  location: location
  kind: 'functionapp'
  sku: { name: 'FC1', tier: 'FlexConsumption' }
  properties: { reserved: true }
}
resource worker 'Microsoft.Web/sites@2024-11-01' = {
  name: '${root}-worker'
  location: location
  kind: 'functionapp,linux'
  tags: tags
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: functionPlan.id
    httpsOnly: true
    publicNetworkAccess: 'Disabled'
    functionAppConfig: {
      runtime: { name: 'python', version: '3.12' }
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${storage.properties.primaryEndpoints.blob}${packages.name}'
          authentication: { type: 'SystemAssignedIdentity' }
        }
      }
      scaleAndConcurrency: {
        instanceMemoryMB: functionMemoryMB
        maximumInstanceCount: maximumFunctionInstances
      }
    }
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      appSettings: [
        { name: 'AzureWebJobsStorage__accountName', value: storage.name }
        { name: 'APP_MODE', value: 'disabled' }
        { name: 'MOCK_POLL_ENABLED', value: '0' }
        { name: 'INGEST_SCHEDULE', value: '0 */15 * * * *' }
        { name: 'AzureWebJobs.ingestion_poll.Disabled', value: 'true' }
      ]
    }
  }
}
// No broad RBAC, secret values, deployment package or image supplied.
// Private networking, DNS, storage/ACR roles, SQL contained identities,
// Graph grants and monitor alert receivers require approved separate changes.
output webId string = web.id
output workerId string = worker.id
output webIdentity string = web.identity.principalId
output workerIdentity string = worker.identity.principalId
output databaseId string = db.id
output registryId string = registry.id
output vaultId string = vault.id
output storageId string = storage.id
output sourceArchiveId string = archive.id
output insightsId string = insights.id
