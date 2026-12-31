targetScope = 'resourceGroup'

// Closed-by-default skeleton. No app image, tenant grants or live database configuration.
@allowed([
  'dev'
  'test'
  'prod'
])
param environment string
@minLength(3)
@maxLength(7)
param prefix string
param location string = resourceGroup().location
param sqlAdminObjectId string
param sqlAdminDisplayName string
param tenantId string = tenant().tenantId
param appSku string = 'B1'
param sqlSku string = 'GP_S_Gen5_1'
@description('For private-dev, use an approved waste_dev_ database name; never target production.')
param databaseName string = 'waste'
@description('Optional reviewed private ACR image reference path with digest, e.g. repo@sha256:...; runtime stays disabled.')
param apiImageDigestPath string = ''
@description('Set false for the independent Jobs path. Existing resources are never retired by this template.')
param includeFunctions bool = true
param functionSku string = 'EP1'
@description('Optional existing delegated App Service integration subnet; reviewed by IT.')
param integrationSubnetId string = ''
@description('Only configure a schedule after source cadence approval; timer remains disabled.')
param ingestSchedule string = '0 */15 * * * *'

var suffix = uniqueString(subscription().subscriptionId, resourceGroup().id, environment)
var name = '${prefix}-${environment}-${suffix}'
var compact = toLower('${prefix}${environment}${suffix}')
var tags = {
  environment: environment
  workload: 'waste-intelligence'
  lifecycle: 'review-gated'
}

resource apiIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${name}-api'
  location: location
  tags: tags
}
resource ingestIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = if (includeFunctions) {
  name: '${name}-ingest'
  location: location
  tags: tags
}
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: compact
  location: location
  tags: tags
  sku: {
    name: 'Premium'
  }
  properties: {
    adminUserEnabled: false
    publicNetworkAccess: 'Disabled'
    networkRuleBypassOptions: 'None'
  }
}
resource apiPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, apiIdentity.id, 'acr-pull')
  scope: registry
  properties: {
    principalId: apiIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
  }
}
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: compact
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    publicNetworkAccess: 'Disabled'
    networkAcls: {
      defaultAction: 'Deny'
      bypass: 'None'
    }
  }
}
resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: {
      enabled: true
      days: 14
    }
    containerDeleteRetentionPolicy: {
      enabled: true
      days: 14
    }
    isVersioningEnabled: true
  }
}
resource stage 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'approved-staging'
  properties: {
    publicAccess: 'None'
  }
}
resource hostStorage 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (includeFunctions) {
  name: guid(storage.id, ingestIdentity.id, 'blob-owner')
  scope: storage
  properties: {
    principalId: ingestIdentity!.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b')
  }
}
resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: compact
  location: location
  tags: tags
  properties: {
    tenantId: tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
    publicNetworkAccess: 'Disabled'
    networkAcls: {
      defaultAction: 'Deny'
      bypass: 'None'
    }
  }
}
resource sql 'Microsoft.Sql/servers@2023-08-01' = {
  name: name
  location: location
  tags: tags
  properties: {
    version: '12.0'
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Disabled'
    administrators: {
      administratorType: 'ActiveDirectory'
      principalType: 'Group'
      login: sqlAdminDisplayName
      sid: sqlAdminObjectId
      tenantId: tenantId
      azureADOnlyAuthentication: true
    }
  }
}
resource db 'Microsoft.Sql/servers/databases@2023-08-01' = {
  parent: sql
  name: databaseName
  location: location
  tags: tags
  sku: {
    name: sqlSku
    tier: 'GeneralPurpose'
  }
  properties: {
    requestedBackupStorageRedundancy: 'Local'
  }
}
resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${name}-logs'
  location: location
  tags: tags
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
    publicNetworkAccessForIngestion: 'Disabled'
    publicNetworkAccessForQuery: 'Disabled'
  }
}
resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${name}-monitor'
  location: location
  kind: 'web'
  tags: tags
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: workspace.id
    publicNetworkAccessForIngestion: 'Disabled'
    publicNetworkAccessForQuery: 'Disabled'
    DisableLocalAuth: true
  }
}
resource apiPlan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: '${name}-api-plan'
  location: location
  kind: 'linux'
  tags: tags
  sku: {
    name: appSku
  }
  properties: {
    reserved: true
  }
}
resource functionPlan 'Microsoft.Web/serverfarms@2023-12-01' = if (includeFunctions) {
  name: '${name}-fn-plan'
  location: location
  kind: 'elastic'
  tags: tags
  sku: {
    name: functionSku
    tier: 'ElasticPremium'
  }
  properties: {
    reserved: true
  }
}
resource web 'Microsoft.Web/sites@2023-12-01' = {
  name: '${name}-api'
  location: location
  kind: 'app,linux,container'
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${apiIdentity.id}': {}
    }
  }
  properties: {
    serverFarmId: apiPlan.id
    httpsOnly: true
    publicNetworkAccess: 'Disabled'
    clientAffinityEnabled: false
    virtualNetworkSubnetId: empty(integrationSubnetId) ? null : integrationSubnetId
    vnetRouteAllEnabled: !empty(integrationSubnetId)
    vnetImagePullEnabled: !empty(integrationSubnetId)
    siteConfig: {
      minTlsVersion: '1.2'
      scmMinTlsVersion: '1.2'
      remoteDebuggingEnabled: false
      ftpsState: 'Disabled'
      http20Enabled: true
      linuxFxVersion: empty(apiImageDigestPath) ? null : 'DOCKER|${registry.properties.loginServer}/${apiImageDigestPath}'
      acrUseManagedIdentityCreds: true
      acrUserManagedIdentityID: apiIdentity.properties.clientId
      appSettings: [
        { name: 'APP_MODE', value: 'disabled' }
        { name: 'DEMO_WRITE_ENABLED', value: '0' }
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
        { name: 'APPLICATIONINSIGHTS_AUTHENTICATION_STRING', value: 'ClientId=${apiIdentity.properties.clientId};Authorization=AAD' }
      ]
    }
  }
}
resource fn 'Microsoft.Web/sites@2023-12-01' = if (includeFunctions) {
  name: '${name}-fn'
  location: location
  kind: 'functionapp,linux'
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${ingestIdentity.id}': {}
    }
  }
  properties: {
    serverFarmId: functionPlan.id
    virtualNetworkSubnetId: empty(integrationSubnetId) ? null : integrationSubnetId
    vnetRouteAllEnabled: !empty(integrationSubnetId)
    httpsOnly: true
    publicNetworkAccess: 'Disabled'
    siteConfig: {
      linuxFxVersion: 'Python|3.12'
      minTlsVersion: '1.2'
      scmMinTlsVersion: '1.2'
      remoteDebuggingEnabled: false
      ftpsState: 'Disabled'
      appSettings: [
        { name: 'FUNCTIONS_EXTENSION_VERSION', value: '~4' }
        { name: 'FUNCTIONS_WORKER_RUNTIME', value: 'python' }
        { name: 'AzureWebJobsStorage__accountName', value: storage.name }
        { name: 'AzureWebJobsStorage__credential', value: 'managedidentity' }
        { name: 'AzureWebJobsStorage__clientId', value: ingestIdentity!.properties.clientId }
        { name: 'AzureWebJobs.poll.Disabled', value: 'true' }
        { name: 'INGEST_SCHEDULE', value: ingestSchedule }
        { name: 'CONNECTOR_MODE', value: 'disabled' }
        { name: 'APP_MODE', value: 'disabled' }
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
        { name: 'APPLICATIONINSIGHTS_AUTHENTICATION_STRING', value: 'ClientId=${ingestIdentity!.properties.clientId};Authorization=AAD' }
      ]
    }
  }
  dependsOn: [
    hostStorage
  ]
}

resource webFTP 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2023-12-01' = {
  parent: web
  name: 'ftp'
  properties: {
    allow: false
  }
}
resource webSCM 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2023-12-01' = {
  parent: web
  name: 'scm'
  properties: {
    allow: false
  }
}
resource fnFTP 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2023-12-01' = if (includeFunctions) {
  parent: fn
  name: 'ftp'
  properties: {
    allow: false
  }
}
resource fnSCM 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2023-12-01' = if (includeFunctions) {
  parent: fn
  name: 'scm'
  properties: {
    allow: false
  }
}

output apiResourceId string = web.id
output functionsResourceId string = includeFunctions ? fn.id : ''
output databaseResourceId string = db.id
output sqlServerResourceId string = sql.id
output storageResourceId string = storage.id
output registryResourceId string = registry.id
output vaultResourceId string = vault.id
output apiPrincipalId string = apiIdentity.properties.principalId
output ingestionPrincipalId string = includeFunctions ? ingestIdentity!.properties.principalId : ''
