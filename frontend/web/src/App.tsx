import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface SplitData {
  id: string;
  name: string;
  description: string;
  encryptedValue: number;
  publicValue1: number;
  publicValue2: number;
  timestamp: number;
  creator: string;
  isVerified: boolean;
  decryptedValue: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [splits, setSplits] = useState<SplitData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingSplit, setCreatingSplit] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newSplitData, setNewSplitData] = useState({ name: "", description: "", value: "", publicValue: "" });
  const [selectedSplit, setSelectedSplit] = useState<SplitData | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [stats, setStats] = useState({ total: 0, verified: 0, totalValue: 0 });
  const [operationHistory, setOperationHistory] = useState<string[]>([]);
  const [showFAQ, setShowFAQ] = useState(false);

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevm = async () => {
      if (!isConnected) return;
      if (isInitialized || !initialize) return;
      try {
        await initialize();
      } catch (error) {
        console.error('FHEVM init failed:', error);
      }
    };
    initFhevm();
  }, [isConnected, isInitialized, initialize]);

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        await fetchSplits();
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [isConnected]);

  const fetchSplits = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setSplits([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const splitsList: SplitData[] = [];
      let totalValue = 0;
      let verifiedCount = 0;
      
      for (const id of businessIds) {
        try {
          const data = await contract.getBusinessData(id);
          const split: SplitData = {
            id,
            name: data.name,
            description: data.description,
            encryptedValue: 0,
            publicValue1: Number(data.publicValue1) || 0,
            publicValue2: Number(data.publicValue2) || 0,
            timestamp: Number(data.timestamp),
            creator: data.creator,
            isVerified: data.isVerified,
            decryptedValue: Number(data.decryptedValue) || 0
          };
          splitsList.push(split);
          if (data.isVerified) {
            verifiedCount++;
            totalValue += Number(data.decryptedValue) || 0;
          }
        } catch (e) {
          console.error('Error loading:', e);
        }
      }
      setSplits(splitsList);
      setStats({ total: splitsList.length, verified: verifiedCount, totalValue });
      addHistory(`Loaded ${splitsList.length} splits`);
    } catch (e) {
      console.error('Failed to load:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const addHistory = (action: string) => {
    setOperationHistory(prev => [`${new Date().toLocaleTimeString()}: ${action}`, ...prev.slice(0, 9)]);
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet first" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createSplit = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM initializing" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingSplit(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating split with FHE..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      const contractAddress = await contract.getAddress();
      const value = parseInt(newSplitData.value) || 0;
      const encryptedResult = await encrypt(contractAddress, address, value);
      const businessId = `split-${Date.now()}`;
      const tx = await contract.createBusinessData(
        businessId,
        newSplitData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        parseInt(newSplitData.publicValue) || 0,
        0,
        newSplitData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction..." });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Split created!" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      await fetchSplits();
      setShowCreateModal(false);
      setNewSplitData({ name: "", description: "", value: "", publicValue: "" });
      addHistory(`Created split: ${newSplitData.name}`);
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected") 
        ? "Transaction rejected" 
        : "Creation failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingSplit(false); 
    }
  };

  const handleDecrypt = async (split: SplitData) => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM initializing" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (split.isVerified) {
      setTransactionStatus({ 
        visible: true, 
        status: "success", 
        message: "Already verified" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      return split.decryptedValue;
    }
    try {
      const contractRead = await getContractReadOnly();
      const contractWrite = await getContractWithSigner();
      if (!contractRead || !contractWrite) return null;
      const contractAddress = await contractWrite.getAddress();
      const encryptedValueHandle = await contractRead.getEncryptedValue(split.id);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(split.id, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await fetchSplits();
      setTransactionStatus({ visible: true, status: "success", message: "Decryption verified!" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      addHistory(`Decrypted split: ${split.name}`);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("already verified")) {
        await fetchSplits();
        return split.decryptedValue;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const handleCheckAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("No contract");
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Contract is available" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addHistory("Checked contract availability");
      }
    } catch (e) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Availability check failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const filteredSplits = splits.filter(split =>
    split.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    split.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
    split.creator.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading Silent Music Splitter...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>Silent Music Splitter</h1>
          <p>Anonymous royalty distribution with FHE</p>
        </div>
        <div className="header-actions">
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>

      <div className="dynamic-background"></div>

      <div className="main-grid">
        <div className="sidebar">
          <div className="stats-panel">
            <h3>Platform Stats</h3>
            <div className="stat-item">
              <span>Total Splits</span>
              <strong>{stats.total}</strong>
            </div>
            <div className="stat-item">
              <span>Verified Data</span>
              <strong>{stats.verified}</strong>
            </div>
            <div className="stat-item">
              <span>Total Value</span>
              <strong>{stats.totalValue}</strong>
            </div>
          </div>

          <div className="actions-panel">
            <button 
              onClick={handleCreateClick} 
              className="action-btn create"
            >
              + New Split
            </button>
            <button 
              onClick={handleCheckAvailability} 
              className="action-btn check"
            >
              Check Contract
            </button>
            <button 
              onClick={() => setShowFAQ(!showFAQ)} 
              className="action-btn faq"
            >
              {showFAQ ? "Hide FAQ" : "Show FAQ"}
            </button>
            <button 
              onClick={fetchSplits} 
              disabled={isRefreshing}
              className="action-btn refresh"
            >
              {isRefreshing ? "Refreshing..." : "Refresh Data"}
            </button>
          </div>

          {showFAQ && (
            <div className="faq-panel">
              <h4>FHE Music Splitter FAQ</h4>
              <div className="faq-item">
                <strong>What is FHE?</strong>
                <p>Fully Homomorphic Encryption allows computation on encrypted data.</p>
              </div>
              <div className="faq-item">
                <strong>How are royalties split?</strong>
                <p>Percentages are encrypted and computed using FHE.</p>
              </div>
              <div className="faq-item">
                <strong>Is my data private?</strong>
                <p>Yes, all splits are encrypted until you choose to decrypt.</p>
              </div>
            </div>
          )}

          <div className="history-panel">
            <h4>Operation History</h4>
            <div className="history-list">
              {operationHistory.map((item, index) => (
                <div key={index} className="history-item">{item}</div>
              ))}
              {operationHistory.length === 0 && (
                <div className="history-item">No operations yet</div>
              )}
            </div>
          </div>
        </div>

        <div className="content-area">
          <div className="content-header">
            <h2>Music Splits</h2>
            <div className="search-box">
              <input 
                type="text" 
                placeholder="Search splits..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>

          <div className="splits-grid">
            {filteredSplits.length === 0 ? (
              <div className="empty-state">
                <p>No splits found</p>
                <button 
                  className="create-btn"
                  onClick={handleCreateClick}
                >
                  Create First Split
                </button>
              </div>
            ) : filteredSplits.map((split) => (
              <div 
                className={`split-card ${split.isVerified ? "verified" : "encrypted"}`} 
                key={split.id}
                onClick={() => setSelectedSplit(split)}
              >
                <div className="split-header">
                  <h3>{split.name}</h3>
                  <span className={`status-badge ${split.isVerified ? "verified" : "encrypted"}`}>
                    {split.isVerified ? "✅ Verified" : "🔒 Encrypted"}
                  </span>
                </div>
                <p className="split-desc">{split.description}</p>
                <div className="split-meta">
                  <div className="meta-item">
                    <span>Public Value:</span>
                    <strong>{split.publicValue1}</strong>
                  </div>
                  <div className="meta-item">
                    <span>Created:</span>
                    <strong>{new Date(split.timestamp * 1000).toLocaleDateString()}</strong>
                  </div>
                </div>
                <div className="split-creator">
                  Creator: {split.creator.substring(0, 6)}...{split.creator.substring(38)}
                </div>
                <div className="split-actions">
                  {split.isVerified ? (
                    <div className="decrypted-value">
                      Decrypted Value: <strong>{split.decryptedValue}</strong>
                    </div>
                  ) : (
                    <button 
                      className="decrypt-btn"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await handleDecrypt(split);
                      }}
                      disabled={!isConnected || !isInitialized}
                    >
                      🔓 Decrypt
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="charts-panel">
            <h3>Distribution Analysis</h3>
            <div className="chart-container">
              <div className="chart-item">
                <div className="chart-bar" style={{ height: `${(stats.verified / Math.max(stats.total, 1)) * 100}%` }}>
                  <span className="chart-label">Verified</span>
                </div>
                <div className="chart-value">{stats.verified}</div>
              </div>
              <div className="chart-item">
                <div className="chart-bar" style={{ height: `${(stats.totalValue / Math.max(stats.total * 100, 1)) * 100}%` }}>
                  <span className="chart-label">Value</span>
                </div>
                <div className="chart-value">{stats.totalValue}</div>
              </div>
              <div className="chart-item">
                <div className="chart-bar" style={{ height: `${(splits.filter(s => !s.isVerified).length / Math.max(stats.total, 1)) * 100}%` }}>
                  <span className="chart-label">Encrypted</span>
                </div>
                <div className="chart-value">{splits.filter(s => !s.isVerified).length}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create New Split</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE Encryption Active</strong>
                <p>Split value will be encrypted with Zama FHE</p>
              </div>
              <div className="form-group">
                <label>Split Name *</label>
                <input 
                  type="text" 
                  value={newSplitData.name} 
                  onChange={(e) => setNewSplitData({...newSplitData, name: e.target.value})} 
                  placeholder="Enter split name..." 
                />
              </div>
              <div className="form-group">
                <label>Description</label>
                <input 
                  type="text" 
                  value={newSplitData.description} 
                  onChange={(e) => setNewSplitData({...newSplitData, description: e.target.value})} 
                  placeholder="Enter description..." 
                />
              </div>
              <div className="form-group">
                <label>Encrypted Value (Integer) *</label>
                <input 
                  type="number" 
                  value={newSplitData.value} 
                  onChange={(e) => setNewSplitData({...newSplitData, value: e.target.value})} 
                  placeholder="Enter value..." 
                />
                <div className="data-type-label">FHE Encrypted</div>
              </div>
              <div className="form-group">
                <label>Public Value *</label>
                <input 
                  type="number" 
                  value={newSplitData.publicValue} 
                  onChange={(e) => setNewSplitData({...newSplitData, publicValue: e.target.value})} 
                  placeholder="Enter public value..." 
                />
                <div className="data-type-label">Public Data</div>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createSplit} 
                disabled={creatingSplit || isEncrypting || !newSplitData.name || !newSplitData.value || !newSplitData.publicValue} 
                className="submit-btn"
              >
                {creatingSplit || isEncrypting ? "Creating..." : "Create Split"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedSplit && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Split Details</h2>
              <button onClick={() => setSelectedSplit(null)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="detail-info">
                <div className="info-row">
                  <span>Name:</span>
                  <strong>{selectedSplit.name}</strong>
                </div>
                <div className="info-row">
                  <span>Description:</span>
                  <strong>{selectedSplit.description}</strong>
                </div>
                <div className="info-row">
                  <span>Creator:</span>
                  <strong>{selectedSplit.creator}</strong>
                </div>
                <div className="info-row">
                  <span>Created:</span>
                  <strong>{new Date(selectedSplit.timestamp * 1000).toLocaleString()}</strong>
                </div>
                <div className="info-row">
                  <span>Public Value:</span>
                  <strong>{selectedSplit.publicValue1}</strong>
                </div>
                <div className="info-row">
                  <span>Status:</span>
                  <strong className={selectedSplit.isVerified ? "verified-text" : "encrypted-text"}>
                    {selectedSplit.isVerified ? "Verified" : "Encrypted"}
                  </strong>
                </div>
                {selectedSplit.isVerified && (
                  <div className="info-row">
                    <span>Decrypted Value:</span>
                    <strong className="decrypted-value">{selectedSplit.decryptedValue}</strong>
                  </div>
                )}
              </div>
              {!selectedSplit.isVerified && (
                <div className="decrypt-section">
                  <h3>FHE Decryption</h3>
                  <p>This split's value is encrypted. Click below to decrypt and verify on-chain.</p>
                  <button 
                    className="decrypt-btn-large"
                    onClick={async () => {
                      await handleDecrypt(selectedSplit);
                      setSelectedSplit(null);
                    }}
                    disabled={!isConnected || !isInitialized}
                  >
                    🔓 Decrypt & Verify
                  </button>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button onClick={() => setSelectedSplit(null)} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}

      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;