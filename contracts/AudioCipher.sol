pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract SilentMusicSplitter is ZamaEthereumConfig {
    
    struct MusicData {
        string name;                    
        euint32 encryptedValue;        
        uint256 publicValue1;          
        uint256 publicValue2;          
        string description;            
        address creator;               
        uint256 timestamp;             
        uint32 decryptedValue; 
        bool isVerified; 
    }
    

    mapping(string => MusicData) public musicData;
    
    string[] public musicIds;
    
    event MusicDataCreated(string indexed musicId, address indexed creator);
    event DecryptionVerified(string indexed musicId, uint32 decryptedValue);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createMusicData(
        string calldata musicId,
        string calldata name,
        externalEuint32 encryptedValue,
        bytes calldata inputProof,
        uint256 publicValue1,
        uint256 publicValue2,
        string calldata description
    ) external {
        require(bytes(musicData[musicId].name).length == 0, "Music data already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedValue, inputProof)), "Invalid encrypted input");
        
        musicData[musicId] = MusicData({
            name: name,
            encryptedValue: FHE.fromExternal(encryptedValue, inputProof),
            publicValue1: publicValue1,
            publicValue2: publicValue2,
            description: description,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedValue: 0,
            isVerified: false
        });
        
        FHE.allowThis(musicData[musicId].encryptedValue);
        
        FHE.makePubliclyDecryptable(musicData[musicId].encryptedValue);
        
        musicIds.push(musicId);
        
        emit MusicDataCreated(musicId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata musicId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(musicData[musicId].name).length > 0, "Music data does not exist");
        require(!musicData[musicId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(musicData[musicId].encryptedValue);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        musicData[musicId].decryptedValue = decodedValue;
        musicData[musicId].isVerified = true;
        
        emit DecryptionVerified(musicId, decodedValue);
    }
    
    function getEncryptedValue(string calldata musicId) external view returns (euint32) {
        require(bytes(musicData[musicId].name).length > 0, "Music data does not exist");
        return musicData[musicId].encryptedValue;
    }
    
    function getMusicData(string calldata musicId) external view returns (
        string memory name,
        uint256 publicValue1,
        uint256 publicValue2,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedValue
    ) {
        require(bytes(musicData[musicId].name).length > 0, "Music data does not exist");
        MusicData storage data = musicData[musicId];
        
        return (
            data.name,
            data.publicValue1,
            data.publicValue2,
            data.description,
            data.creator,
            data.timestamp,
            data.isVerified,
            data.decryptedValue
        );
    }
    
    function getAllMusicIds() external view returns (string[] memory) {
        return musicIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}